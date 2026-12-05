import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";
import { getSupabaseClient } from "./supabase";
import { isNativeAndroid, openNativePath } from "./native-app";

const TOKEN_KEY = "quranos:native-push-token";
let handlersReady = false;

function storedToken() {
  return window.localStorage.getItem(TOKEN_KEY);
}

async function nativePushAvailable(): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc("native_guardian_push_configured");
  if (error) return false;
  return data === true;
}

async function saveToken(token: string) {
  const { data, error } = await getSupabaseClient().rpc("register_my_native_guardian_token", {
    target_token: token,
  });
  if (error || data !== true) throw error ?? new Error("native_token_not_registered");
  window.localStorage.setItem(TOKEN_KEY, token);
}

export async function registerNativeNotificationHandlers() {
  if (!isNativeAndroid() || handlersReady) return;

  await PushNotifications.addListener("registration", token => {
    // A refreshed token must be stored only after the signed-in guardian has
    // explicitly enabled notifications on this device.
    if (storedToken()) void saveToken(token.value).catch(() => undefined);
  });
  await PushNotifications.addListener("pushNotificationActionPerformed", action => {
    const path = action.notification.data?.path;
    if (typeof path === "string" && path.startsWith("/parent/") && !path.startsWith("//")) {
      openNativePath(path);
    }
  });
  await LocalNotifications.addListener("localNotificationActionPerformed", action => {
    if (action.notification.extra?.path === "/parent") openNativePath("/parent");
  });
  handlersReady = true;
}

export async function getNativeGuardianPushStatus() {
  if (!await nativePushAvailable()) return "unconfigured" as const;
  const permission = await PushNotifications.checkPermissions();
  if (permission.receive === "denied") return "denied" as const;
  const token = storedToken();
  if (!token) return "available" as const;
  const { data, error } = await getSupabaseClient().rpc("has_my_native_guardian_token", { target_token: token });
  if (error) throw error;
  return data === true ? "enabled" as const : "available" as const;
}

export async function enableNativeGuardianPush() {
  if (!await nativePushAvailable()) return "unconfigured" as const;
  await registerNativeNotificationHandlers();
  let permission = await PushNotifications.checkPermissions();
  if (permission.receive === "prompt") permission = await PushNotifications.requestPermissions();
  if (permission.receive !== "granted") return "denied" as const;

  await Promise.all([
    PushNotifications.createChannel({ id: "guardian_absence", name: "غياب الأبناء", importance: 5, visibility: 1, sound: "absence.wav" }),
    PushNotifications.createChannel({ id: "guardian_learning", name: "الحفظ والمراجعة", importance: 4, visibility: 1, sound: "learning.wav" }),
    PushNotifications.createChannel({ id: "guardian_messages", name: "رسائل المدرسة", importance: 4, visibility: 1, sound: "message.wav" }),
    PushNotifications.createChannel({ id: "guardian_absence_silent", name: "غياب الأبناء دون صوت", importance: 4, visibility: 1, sound: "silence.wav" }),
    PushNotifications.createChannel({ id: "guardian_learning_silent", name: "الحفظ والمراجعة دون صوت", importance: 4, visibility: 1, sound: "silence.wav" }),
    PushNotifications.createChannel({ id: "guardian_messages_silent", name: "رسائل المدرسة دون صوت", importance: 4, visibility: 1, sound: "silence.wav" }),
  ]);

  const token = await new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("fcm_registration_timeout")), 15000);
    void PushNotifications.addListener("registration", value => {
      window.clearTimeout(timer);
      resolve(value.value);
    }).then(handle => {
      void PushNotifications.addListener("registrationError", error => {
        window.clearTimeout(timer);
        reject(new Error(error.error));
      }).then(errorHandle => {
        void PushNotifications.register().catch(reject).finally(() => {
          window.setTimeout(() => { void handle.remove(); void errorHandle.remove(); }, 15000);
        });
      });
    }).catch(reject);
  });
  await saveToken(token);
  return "enabled" as const;
}

export async function disableNativeGuardianPush() {
  const token = storedToken();
  if (token) {
    const { error } = await getSupabaseClient().rpc("delete_my_native_guardian_token", { target_token: token });
    if (error) throw error;
  }
  window.localStorage.removeItem(TOKEN_KEY);
  return "available" as const;
}

export async function revokeNativeTokenBeforeSignOut() {
  if (!isNativeAndroid()) return;
  await disableNativeGuardianPush();
}

export async function showNativeTestNotification(sound: boolean) {
  let permission = await LocalNotifications.checkPermissions();
  if (permission.display === "prompt") permission = await LocalNotifications.requestPermissions();
  if (permission.display !== "granted") throw new Error("notification_permission_required");
  const channelId = sound ? "guardian_test_sound" : "guardian_test_silent";
  await LocalNotifications.createChannel({ id: channelId, name: "اختبار إشعارات المدرسة", importance: 4, sound: sound ? "message.wav" : "silence.wav" });
  await LocalNotifications.schedule({ notifications: [{
    id: Math.floor(Date.now() / 1000),
    title: "إشعار تجريبي من المدرسة",
    body: "هذه تجربة لظهور الإشعار وصوت الهاتف، وليست تنبيهًا عن طالب.",
    channelId,
    extra: { path: "/parent" },
  }] });
}
