import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { isNativeAndroid } from "./native-app";

function safeName(value: string): string {
  return value.replace(/[\\/\x00-\x1f:*?"<>|]/g, "_").slice(0, 100) || "quranos-document.pdf";
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.readAsDataURL(blob);
  });
}

export function registerNativeDownloads() {
  if (!isNativeAndroid()) return;

  document.addEventListener("click", event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest("a[download]");
    if (!(link instanceof HTMLAnchorElement) || !link.href) return;
    event.preventDefault();
    event.stopPropagation();

    void (async () => {
      const response = await fetch(link.href);
      if (!response.ok) throw new Error("download_failed");
      const blob = await response.blob();
      if (blob.size > 25 * 1024 * 1024) throw new Error("download_too_large");
      const filename = safeName(link.download || new URL(link.href).pathname.split("/").pop() || "quranos-document.pdf");
      const path = `exports/${Date.now()}-${filename}`;
      const result = await Filesystem.writeFile({ path, data: await dataUrl(blob), directory: Directory.Cache, recursive: true });
      await Share.share({ title: filename, dialogTitle: "حفظ أو مشاركة الملف", url: result.uri });
    })().catch(() => {
      window.alert("تعذر حفظ الملف. أعد المحاولة أو افتح المنصة في المتصفح لتنزيله.");
    });
  }, true);
}
