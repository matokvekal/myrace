/**
 * In automatic mode the engine owns the page of the scene on air: a scene reports how many pages it has and shows the
 * page the engine asks for, so every page airs before the next scene. Outside it (a pinned view), no driver: the view
 * pages itself on its own timer.
 */
import { createContext } from "react";

export interface PageDriverState {
  page: number;
  report: (count: number, ms: number) => void;
}

export const PageDriver = createContext<PageDriverState | null>(null);
