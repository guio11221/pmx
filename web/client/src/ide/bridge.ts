import type { IdeBridge } from "@web/ide.ts";

/** Posta na página por desktop/src/preload.cjs. */
export const bridge = (window as unknown as { ide: IdeBridge }).ide;
