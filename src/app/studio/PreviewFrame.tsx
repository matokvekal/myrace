/**
 * The planner's TV preview (inside a 1920×1080 iframe): the real TV screen, drawing only what the
 * planner posts to it from the same site. It reads and writes nothing.
 */
import React, { useEffect, useMemo, useState } from "react";
import type { BroadcastPayload } from "../../shared/broadcast/studio";
import { AdvertisingProvider } from "../share/advertising/AdvertisingProvider";
import { ADVERTISING_DISABLED, staticSource } from "../share/advertising/source";
import { BroadcastView } from "../share/broadcast/BroadcastView";
import { phaseOf, type SnapshotInput } from "../share/broadcast/core/snapshot";
import { studioAdvertising } from "../share/studio/adSource";

export interface PreviewMessage {
  type: "studio-preview";
  input: SnapshotInput;
  payload: BroadcastPayload;
  show: "board" | "spot" | "break";
  layout: "modern" | "classic";
  turn: number;
}

export default function StudioPreviewFrame() {
  const [message, setMessage] = useState<PreviewMessage | null>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === "studio-preview") setMessage(e.data as PreviewMessage);
    };
    window.addEventListener("message", onMessage);
    window.parent?.postMessage({ type: "studio-preview-ready" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const source = useMemo(() => staticSource((message && studioAdvertising(message.payload)) || ADVERTISING_DISABLED, "preview"), [message]);
  if (!message) return null;
  const { input, payload, show, layout, turn } = message;
  return (
    <AdvertisingProvider source={source} scope={{ phase: phaseOf(input.race, input.waves) }}>
      <BroadcastView
        key={`${show}:${layout}:${input.updatedAt}`}
        {...input}
        tab="race"
        auto
        layout={layout}
        spotlight="off"
        studio={{ payload, force: show, turn }}
        onSelectTab={() => undefined}
        onExit={() => undefined}
      />
    </AdvertisingProvider>
  );
}
