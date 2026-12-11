import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installNavigationHistory } from "@/lib/navigation-history";
import { registerPwaServiceWorker } from "@/lib/pwa";
import { registerNativeAppHandlers } from "@/lib/native-app";
import { registerNativeNotificationHandlers } from "@/lib/native-notifications";
import { registerNativeDownloads } from "@/lib/native-downloads";

installNavigationHistory(window);
registerPwaServiceWorker();
void registerNativeAppHandlers();
void registerNativeNotificationHandlers();
registerNativeDownloads();

createRoot(document.getElementById("root")!).render(<App />);
