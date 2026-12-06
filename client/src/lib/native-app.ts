import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";

export const isNativeAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

function safeInternalPath(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !["quranosdz.com", "www.quranosdz.com", "quran-school-platform-livid.vercel.app"].includes(url.hostname)) return null;
    const path = `${url.pathname}${url.search}${url.hash}`;
    if (!path.startsWith("/") || path.startsWith("//")) return null;
    return path;
  } catch { return null; }
}

export function openNativePath(path: string) {
  if (!path.startsWith("/") || path.startsWith("//")) return;
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export async function registerNativeAppHandlers() {
  if (!isNativeAndroid()) return;

  await App.addListener("backButton", ({ canGoBack }) => {
    const mushafClose = document.querySelector<HTMLButtonElement>("[data-mushaf-close]");
    if (mushafClose) { mushafClose.click(); return; }
    if (canGoBack && window.location.pathname !== "/login") {
      window.history.back();
    } else {
      void App.minimizeApp();
    }
  });

  await App.addListener("appUrlOpen", ({ url }) => {
    const path = safeInternalPath(url);
    if (path) openNativePath(path);
  });

  const launch = await App.getLaunchUrl();
  if (launch?.url) {
    const path = safeInternalPath(launch.url);
    if (path) openNativePath(path);
  }
}
