import type { CarStyle } from "./CarMesh";
import { loadCarModels, modelFile } from "./CarMesh";

const loading = new Map<CarStyle, Promise<void>>();

/** Fetches each shell once, whoever asks first. A failed one is forgotten, so asking again retries it. */
export function carModelsReady(styles: Iterable<CarStyle>): Promise<void> {
  return Promise.all([...new Set(styles)].map(style => {
    let file = loading.get(style);
    if (!file) {
      file = loadCarModels([import.meta.env.BASE_URL + modelFile(style)]);
      file.catch(() => loading.delete(style));
      loading.set(style, file);
    }
    return file;
  })).then(() => undefined);
}

/**
 * Brings the shells in while the player is still choosing, in the order given and one at a time so
 * the menu stays smooth. By the start of a race most are already here.
 */
export async function preloadCarModels(styles: CarStyle[]): Promise<void> {
  for (const style of styles) {
    await new Promise<void>(resume => { if ("requestIdleCallback" in window) requestIdleCallback(() => resume(), { timeout: 1500 }); else setTimeout(resume, 200); });
    try { await carModelsReady([style]); } catch { return; /* Whoever needs it will ask again, and say so. */ }
  }
}
