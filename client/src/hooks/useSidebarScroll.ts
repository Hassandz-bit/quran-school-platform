import { useLayoutEffect, useRef } from "react";

/** Restore once. During navigation the live list owns its scroll position. */
export function useSidebarScroll(key: string, page?: string) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    try {
      const saved = Number(window.sessionStorage.getItem(key));
      if (Number.isFinite(saved)) list.scrollTop = saved;
    } catch { /* Storage is optional. */ }

    const save = () => {
      try { window.sessionStorage.setItem(key, String(list.scrollTop)); }
      catch { /* Keep navigation usable without storage. */ }
    };
    list.addEventListener("scroll", save, { passive: true });
    return () => list.removeEventListener("scroll", save);
  }, [key]);

  // Back/forward and deep links may select a hidden item. Never scroll the
  // document or move a visible (even partially visible) button under the pointer.
  useLayoutEffect(() => {
    const list = ref.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active || !list.clientHeight) return;
    const bounds = list.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    if (item.bottom <= bounds.top) list.scrollTop += item.top - bounds.top;
    else if (item.top >= bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
  }, [page]);

  return ref;
}
