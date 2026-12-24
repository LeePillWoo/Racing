/** Small choices remembered between visits. Storage can be blocked, and then they last for the page. */
export function recall<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key) as T | null;
    if (saved && allowed.includes(saved)) return saved;
  } catch { /* The default is fine. */ }
  return fallback;
}
export function remember(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* Not remembered, still applied. */ }
}

export type Motion = "full" | "calm";
export const MOTIONS: { id: Motion; label: string }[] = [{ id: "full", label: "그대로" }, { id: "calm", label: "줄임" }];
const MOTION_KEY = "apex.motion";

/** How much the camera moves. Until the player says otherwise it follows the system's own setting. */
export function loadMotion(): Motion {
  const system = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return recall(MOTION_KEY, ["full", "calm"], system ? "calm" : "full");
}
export function saveMotion(motion: Motion): void { remember(MOTION_KEY, motion); }
