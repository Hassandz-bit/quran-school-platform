import { createClient } from 'npm:@supabase/supabase-js@2.110.7';
import { generateVAPIDKeys, sendNotification } from 'npm:web-push@3.6.7';

function allowedEndpoint(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') &&
      (['fcm.googleapis.com','android.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname) ||
        u.hostname.endsWith('.push.apple.com') || u.hostname.endsWith('.notify.windows.com'));
  } catch { return false; }
}
function equalSecret(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let different = 0;
  for (let i=0;i<a.length;i++) different |= a.charCodeAt(i)^b.charCodeAt(i);
  return different === 0;
}
Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed',{status:405});
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
    const {data:secret,error:secretError}=await admin.rpc('guardian_phone_push_cron_secret');
    if(secretError || typeof secret !== 'string' || !equalSecret(request.headers.get('x-quranos-cron-secret') ?? '',secret)) return new Response('Unauthorized',{status:401});
    let {data:config,error:configError}=await admin.from('guardian_phone_push_config').select('public_key,private_key').eq('id',true).maybeSingle();
    if(configError) throw configError;
    if(!config) {
      const keys=generateVAPIDKeys();
      const {error}=await admin.from('guardian_phone_push_config').upsert({id:true,public_key:keys.publicKey,private_key:keys.privateKey},{onConflict:'id',ignoreDuplicates:true});
      if(error) throw error;
      const loaded=await admin.from('guardian_phone_push_config').select('public_key,private_key').eq('id',true).single();
      if(loaded.error) throw loaded.error;
      config=loaded.data;
    }
    const {data:deliveries,error}=await admin.rpc('claim_guardian_phone_push');
    if(error) throw error;
    let sent=0,failed=0;
    await Promise.all((deliveries ?? []).map(async (d:any)=>{
      let status='sent'; let invalid=false;
      try {
        if(!allowedEndpoint(d.endpoint)) throw new Error('invalid endpoint');
        await sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth_key}},JSON.stringify({title:d.title,body:d.body,url:d.url,tag:d.tag,silent:d.silent}),{
          TTL:3600,urgency:'high',timeout:10000,vapidDetails:{subject:'https://quranosdz.com',publicKey:config!.public_key,privateKey:config!.private_key}
        });
        sent++;
      } catch(e) {
        const code=(e as {statusCode?:number}).statusCode;
        invalid=code===404||code===410;
        status=invalid||d.attempt>=5||!allowedEndpoint(d.endpoint)?'failed':'pending';
        failed++;
      }
      const {error:finishError}=await admin.from('guardian_phone_push_queue').update({status,due_at:new Date(Date.now()+Math.min(3600,60*2**d.attempt)*1000).toISOString()}).eq('id',d.delivery_id).eq('attempts',d.attempt).eq('status','processing');
      if(finishError) throw finishError;
      // Invalid endpoints stop being claimed; the guardian can register again.
    }));
    return Response.json({ok:true,claimed:deliveries?.length??0,sent,failed});
  } catch {
    return Response.json({error:'push_dispatch_failed'},{status:500});
  }
});
