/**
 * Screens that keep their own approved look: LIVE (its card styles), Race TV and Broadcast Studio.
 */
export function usesDesignLayer(pathname: string, search: string): boolean {
  if (/^\/race\/[^/]+\/heat\//.test(pathname)) return false;
  if (/^\/studio/.test(pathname)) return false;
  if (/^\/share\//.test(pathname) && new URLSearchParams(search).get("view") === "tv") return false;
  return true;
}
