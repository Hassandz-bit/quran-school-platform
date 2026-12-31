import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { getSupabaseClient } from "@/lib/supabase";
import { isPaperWebAvailable } from "@/lib/paper-web-only";
import { isAcademicSyncNetworkFailure } from "@/lib/academic-sync-error";

// A short-lived, identity-scoped probe avoids one RPC per deletion button.
// This controls visibility only; every mutation is authorized by the database.
const probes = new Map<string, { until: number; result: Promise<boolean | null> }>();
export function useAcademicLifecycleAvailability() {
  const { user, school } = useAuth();
  const key = `${user?.id ?? ""}:${school?.id ?? ""}`;
  const [state, setState] = useState({ key: "", enabled: false });
  useEffect(() => {
    let live = true;
    if (!user?.id || !school?.id || !isPaperWebAvailable()) return;
    const refresh = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      let probe = probes.get(key);
      if (!probe || probe.until <= Date.now()) {
        const result = Promise.resolve().then(async () => {
          const { data, error } = await getSupabaseClient().rpc("get_academic_lifecycle_capabilities");
          if (error && isAcademicSyncNetworkFailure(error, navigator.onLine)) return null;
          return !error && data?.version === 1 && data.substitution === true && data.safeDeletion === true;
        }).catch(() => null);
        if (probes.size > 32) probes.clear();
        probe = { until: Date.now() + 10_000, result };
        probes.set(key, probe);
      }
      void probe.result.then(enabled => { if (live && enabled !== null) setState({ key, enabled }); });
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("online", refresh); window.removeEventListener("focus", refresh); };
  }, [key, user?.id, school?.id]);
  return state.key === key && state.enabled;
}
