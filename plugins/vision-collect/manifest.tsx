/** VISION COLLECT's screens. Deleting plugins/vision-collect removes them: the app finds plugins by folder. */
import { lazy } from "react";
import type { PluginRoute } from "../../src/app/plugins/routes";

const CollectPage = lazy(() => import("./ui/CollectPage"));
const DatasetPage = lazy(() => import("./ui/DatasetPage"));

export const routes: PluginRoute[] = [
  { path: "/race/:id/vision-collect", element: <CollectPage /> },
  { path: "/vision-collect", element: <DatasetPage /> },
];
