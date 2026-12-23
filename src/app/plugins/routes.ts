/**
 * Screens added by drop-in plugins (plugins/<name>/manifest.tsx). A plugin that is deleted simply stops being found.
 * Keep manifests tiny: they are part of the app's first load, their screens are lazy.
 */
import type { ReactElement } from "react";

export interface PluginRoute { path: string; element: ReactElement }

const found = import.meta.glob<{ routes?: PluginRoute[] }>("../../../plugins/*/manifest.tsx", { eager: true });
export const pluginRoutes = (): PluginRoute[] => Object.values(found).flatMap((m) => m.routes ?? []);
