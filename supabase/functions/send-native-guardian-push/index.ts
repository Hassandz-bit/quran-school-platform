import { createClient } from 'npm:@supabase/supabase-js@2.110.7';

type ServiceAccount = { project_id: string; client_email: string; private_key: string };
type Delivery = { delivery_id: string; token: string; title: string; body: string; path: string; channel_id: string; sound: boolean; attempt: number };

function constantTimeEqual(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function accessToken(account: ServiceAccount) {
  if (!/^[a-z0-9-]{6,100}$/.test(account.project_id) ||
      !account.client_email.endsWith('.gserviceaccount.com') ||
      !account.private_key.includes('BEGIN PRIVATE KEY')) throw new Error('invalid_firebase_account');
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const payload = base64url(new TextEncoder().encode(JSON.stringify({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })));
  const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${payload}`)));
  const result = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${payload}.${base64url(signature)}` }),
  });
  if (!result.ok) throw new Error('firebase_oauth_failed');
  const json = await result.json();
  if (typeof json.access_token !== 'string') throw new Error('firebase_oauth_missing_token');
  return json.access_token as string;
}

async function send(account: ServiceAccount, bearer: string, delivery: Delivery) {
  const channel = ['guardian_absence', 'guardian_learning', 'guardian_messages'].includes(delivery.channel_id)
    ? delivery.channel_id : 'guardian_messages';
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: {
      token: delivery.token,
      notification: { title: delivery.title, body: delivery.body },
      data: { path: delivery.path },
      android: { priority: 'HIGH', ttl: '3600s', notification: {
        channel_id: delivery.sound ? channel : `${channel}_silent`,
        tag: delivery.delivery_id,
      } },
    } }),
  });
  if (response.ok) return 'sent';
  if (response.status === 404 || response.status === 410) return 'invalid';
  if (response.status === 400) {
    const error = await response.json().catch(() => ({}));
    const code = error?.error?.details?.find?.((entry: { errorCode?: string }) => entry.errorCode)?.errorCode;
    if (code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT') return 'invalid';
  }
  return 'retry';
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: secret, error: secretError } = await admin.rpc('guardian_phone_push_cron_secret');
    if (secretError || typeof secret !== 'string' || !constantTimeEqual(request.headers.get('x-quranos-cron-secret') ?? '', secret))
      return new Response('Unauthorized', { status: 401 });
    const { data: configured, error: configError } = await admin.rpc('native_guardian_push_configured');
    if (configError || configured !== true) return Response.json({ ok: true, configured: false });
    const raw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
    if (!raw) throw new Error('firebase_account_missing');
    const account = JSON.parse(raw) as ServiceAccount;
    const bearer = await accessToken(account);
    const { data, error } = await admin.rpc('claim_native_guardian_push');
    if (error) throw error;
    let sent = 0, failed = 0;
    for (const delivery of (data ?? []) as Delivery[]) {
      let outcome: 'sent' | 'invalid' | 'retry' = 'retry';
      try { outcome = await send(account, bearer, delivery); } catch { /* retry with bounded attempts */ }
      const status = outcome === 'sent' ? 'sent' : outcome === 'invalid' || delivery.attempt >= 5 ? 'failed' : 'pending';
      const finished = await admin.rpc('finish_native_guardian_push', {
        target_id: delivery.delivery_id, target_attempt: delivery.attempt, target_status: status,
      });
      if (finished.error || finished.data !== true) throw new Error('native_delivery_finish_failed');
      if (outcome === 'invalid') await admin.from('native_guardian_tokens').delete().eq('token', delivery.token);
      if (status === 'sent') sent++; else failed++;
    }
    return Response.json({ ok: true, claimed: data?.length ?? 0, sent, failed });
  } catch {
    return Response.json({ error: 'native_push_dispatch_failed' }, { status: 500 });
  }
});
