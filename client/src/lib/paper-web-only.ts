import { Capacitor } from "@capacitor/core";

// Paper intake is intentionally web-only. A browser on Android is still the web;
// an installed Capacitor application must not mount the scanner or its route.
export function isPaperWebAvailable(): boolean {
 return !Capacitor.isNativePlatform() && Capacitor.getPlatform() === "web";
}
