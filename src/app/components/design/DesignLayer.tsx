import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAppearance } from "@/stores/appearanceStore";
import "../../main/modern/design.css";
import { usesDesignLayer } from "./designRoutes";

/** Marks <html> while the Modern design layer applies. Draws nothing and holds no race data. */
export default function DesignLayer() {
  const modern = useAppearance((s) => s.appearance) === "modern";
  const { pathname, search } = useLocation();
  const on = modern && usesDesignLayer(pathname, search);

  useEffect(() => {
    const root = document.documentElement;
    if (!on) return;
    root.setAttribute("data-design", "modern");
    // The Modern fonts are bundled; if they can't load (offline, first time) the fallbacks are used.
    void import("../../main/modern/fonts").catch(() => {});
    return () => root.removeAttribute("data-design");
  }, [on]);

  return null;
}
