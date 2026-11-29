import React from "react";
import type { SceneId } from "./types";

/** A scene that throws must never take the broadcast down: report it (the engine skips it) and show nothing for it. */
export class SceneBoundary extends React.Component<{ sceneId: SceneId; onError: (id: SceneId) => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError(this.props.sceneId);
  }
  componentDidUpdate(prev: { sceneId: SceneId }) {
    if (prev.sceneId !== this.props.sceneId && this.state.failed) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? <div data-testid="tv-scene-failed" /> : this.props.children;
  }
}
