/** Where the player watches the race from. The order here is the order the C key steps through. */
export type ViewId = "chase" | "far" | "bonnet" | "driver";

export const VIEWS: { id: ViewId; label: string }[] = [
  { id: "chase", label: "차 뒤" },
  { id: "far", label: "멀리" },
  { id: "bonnet", label: "보닛" },
  { id: "driver", label: "운전석" },
];

const STORAGE_KEY = "apex.view";

export function loadView(): ViewId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return VIEWS.find(view => view.id === saved)?.id ?? "chase";
  } catch { return "chase"; }
}

export function saveView(id: ViewId): void {
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* Not remembered, still applied. */ }
}

export function nextView(id: ViewId): ViewId {
  return VIEWS[(VIEWS.findIndex(view => view.id === id) + 1) % VIEWS.length].id;
}
