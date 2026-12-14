import { getSupabaseClient } from "./supabase.ts";
import { isNativeAndroid } from "./native-app.ts";
import { disableNativeGuardianPush, enableNativeGuardianPush, getNativeGuardianPushStatus, showNativeTestNotification } from "./native-notifications.ts";

// Public VAPID key only. V2 environments must configure the public/private pair
// together. The matching private key belongs only in the server-side Edge
// Function secret store and must never be bundled into the client.
export const GUARDIAN_PUSH_PUBLIC_VAPID_KEY = String(
  import.meta.env.VITE_GUARDIAN_PUSH_PUBLIC_VAPID_KEY ?? ""
).trim();

export type GuardianPushStatus =
  | "unconfigured"
  | "unsupported"
  | "denied"
  | "available"
  | "enabled";

export class GuardianPushError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GuardianPushError";
  }
}

function isValidVapidKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(value)) return false;
  try {
    const bytes = new Uint8Array(base64UrlToArrayBuffer(value));
    return bytes.length === 65 && bytes[0] === 4;
  } catch { return false; }
}

function configuredVapidKey(settings: GuardianPhoneSettings): string | undefined {
  // The current server key is authoritative; never silently fall back if it is malformed.
  if (settings.publicKey) return isValidVapidKey(settings.publicKey) ? settings.publicKey : undefined;
  return isValidVapidKey(GUARDIAN_PUSH_PUBLIC_VAPID_KEY) ? GUARDIAN_PUSH_PUBLIC_VAPID_KEY : undefined;
}

function matchesVapidKey(subscription: PushSubscription, publicKey: string): boolean {
  const actual = subscription.options.applicationServerKey;
  if (!actual) return false;
  const expected = new Uint8Array(base64UrlToArrayBuffer(publicKey));
  const bytes = new Uint8Array(actual);
  return bytes.length === expected.length && bytes.every((byte, index) => byte === expected[index]);
}

function supportsGuardianPush(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function base64UrlToArrayBuffer(value: string): ArrayBuffer {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);

  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }

  return buffer;
}

function serializeSubscription(subscription: PushSubscription) {
  const json = subscription.toJSON();
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh;
  const authKey = json.keys?.auth;

  if (!endpoint || !p256dh || !authKey) {
    throw new GuardianPushError("push_subscription_incomplete");
  }

  return { endpoint, p256dh, authKey };
}

async function registerSubscription(subscription: PushSubscription): Promise<void> {
  const { endpoint, p256dh, authKey } = serializeSubscription(subscription);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("register_my_guardian_push_subscription", {
    target_endpoint: endpoint,
    target_p256dh: p256dh,
    target_auth_key: authKey,
    target_user_agent: navigator.userAgent.slice(0, 512),
  });

  if (error) throw error;
  if (data !== true) throw new GuardianPushError("push_subscription_not_registered");
}

async function isSubscriptionOwnedByCurrentGuardian(
  subscription: PushSubscription
): Promise<boolean> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("has_my_guardian_push_subscription", {
    target_endpoint: subscription.endpoint,
  });

  if (error) throw error;
  return data === true;
}

export async function getGuardianPushStatus(): Promise<GuardianPushStatus> {
  if (isNativeAndroid()) return getNativeGuardianPushStatus();
  if (!supportsGuardianPush()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const settings = await getGuardianPhoneSettings();
  const publicKey = configuredVapidKey(settings);
  if (!publicKey) return "unconfigured";

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription || !matchesVapidKey(subscription, publicKey)) return "available";

  return (await isSubscriptionOwnedByCurrentGuardian(subscription))
    ? "enabled"
    : "available";
}

export async function enableGuardianPush(): Promise<GuardianPushStatus> {
  if (isNativeAndroid()) return enableNativeGuardianPush();
  if (!supportsGuardianPush()) return "unsupported";

  let permission = Notification.permission;
  if (permission === "default") {
    // This function must only be called from an explicit user gesture.
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") return "denied";

  const settings = await getGuardianPhoneSettings();
  const publicKey = configuredVapidKey(settings);
  if (!publicKey) return "unconfigured";
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();

  if (subscription && !matchesVapidKey(subscription, publicKey)) {
    // An older deployment may have registered this browser with a different key.
    // Recreate the browser subscription only after an explicit enable gesture.
    if (await isSubscriptionOwnedByCurrentGuardian(subscription)) {
      const { data, error } = await getSupabaseClient().rpc("delete_my_guardian_push_subscription", {
        target_endpoint: subscription.endpoint,
      });
      if (error) throw error;
      if (data !== true) throw new GuardianPushError("push_subscription_not_deleted");
    }
    if (!await subscription.unsubscribe()) {
      throw new GuardianPushError("push_subscription_not_deleted");
    }
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToArrayBuffer(
        publicKey
      ),
    });
  }

  await registerSubscription(subscription);
  return "enabled";
}

export async function disableGuardianPush(): Promise<GuardianPushStatus> {
  if (isNativeAndroid()) return disableNativeGuardianPush();
  if (!supportsGuardianPush()) return "unsupported";

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    return Notification.permission === "denied" ? "denied" : "available";
  }

  const endpoint = subscription.endpoint;
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("remove_my_portal_push_context", {
    target_context: "guardian",
    target_endpoint: endpoint,
  });
  if (error) throw error;
  // A shared browser subscription may still be opted in for staff or teacher.
  if (data === true) await subscription.unsubscribe();
  return "available";
}

export type GuardianPhoneSettings = {
  publicKey?: string;
  attendance: boolean;
  learning: boolean;
  messages: boolean;
  sound: boolean;
  details: boolean;
};
export async function getGuardianPhoneSettings(): Promise<GuardianPhoneSettings> {
  const { data, error } = await getSupabaseClient().rpc("get_guardian_phone_push_settings");
  if (error || !data) throw error ?? new Error("push_settings_unavailable");
  return data as GuardianPhoneSettings;
}
export async function saveGuardianPhoneSettings(settings: GuardianPhoneSettings): Promise<void> {
  const { publicKey, ...preferences } = settings;
  const { error } = await getSupabaseClient().rpc("save_guardian_phone_push_settings", { settings: preferences });
  if (error) throw error;
}
export async function testGuardianPhoneNotification(settings: GuardianPhoneSettings): Promise<void> {
  if (isNativeAndroid()) return showNativeTestNotification(settings.sound);
  if (Notification.permission !== "granted") throw new Error("push_permission_required");
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification("إشعار تجريبي من المدرسة", {
    body: "هذه تجربة لظهور الإشعار وصوت الهاتف، وليست تنبيهًا عن طالب.",
    icon: "/pwa-icon-192.svg?v=3d-1", tag: "quranos-phone-test", silent: !settings.sound,
    data: { url: "/parent" },
  });
}
