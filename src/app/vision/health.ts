/** The one indicator of the race menu: operational (green), waiting or degraded (amber), failed or unavailable (red). */
export type Aggregate = "green" | "amber" | "red";
export function aggregateHealth(cameras: ("green" | "amber" | "red")[]): Aggregate {
  if (!cameras.length) return "amber"; // nothing connected yet: waiting
  if (cameras.every((c) => c === "red")) return "red"; // every camera has failed or gone silent
  if (cameras.some((c) => c === "red") || cameras.some((c) => c === "amber")) return "amber"; // degraded: some cameras are not working
  return "green";
}
export const HEALTH_TEXT: Record<Aggregate, { symbol: string; label: string }> = {
  green: { symbol: "●", label: "Cameras operational" },
  amber: { symbol: "◐", label: "Cameras waiting or degraded" },
  red: { symbol: "✕", label: "Cameras failed or unavailable" },
};
