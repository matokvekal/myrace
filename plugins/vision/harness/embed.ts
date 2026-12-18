/**
 * The CAMERA modal's page: the real pipeline (harness/main.ts) with the lab controls hidden and a small camera interface on top:
 * header (name, state, settings, close), the live picture with its overlays, and one line of numbers. No wizard, no start button:
 * the camera opens and starts by itself once the app has said which race and riders it serves.
 * It reports validated crossings to the app (postMessage) and never decides what counts: the app registers through the race engine.
 */
import { MODEL_SETS } from "../recognition/models";
import { isToCamera, type FromCamera, type ToCamera } from "../embed/protocol";
import { embedHooks, type HeartbeatInfo } from "./embedHooks";

type El<T extends HTMLElement = HTMLElement> = T;
export interface EmbedApi {
  $: <T extends HTMLElement = HTMLInputElement>(id: string) => T;
  camera0: { id: string; readonly name: string; readonly role: "front" | "rear"; readonly position: string };
  queue: { length: number };
  beep: { enabled: boolean; volume: number; save(): void; unlock(): void };
  overlay: { setDebug(on: boolean): void };
  start(): void;
  stop(): void;
  sync(): Promise<void>;
  counts(): { detected: number; registered: number; running: boolean };
  setStartList(bibs: string[]): void;
  lastBib(): string;
  health(): { det: number; errors: number; stopped: boolean } | null;
}

const QUADRANTS = [
  { id: "front-left", label: "FRONT LEFT", role: "front" },
  { id: "front-right", label: "FRONT RIGHT", role: "front" },
  { id: "rear-left", label: "REAR LEFT", role: "rear" },
  { id: "rear-right", label: "REAR RIGHT", role: "rear" },
] as const;

const MODEL_LABEL: Record<string, string> = {
  "v5-mobile-en": "PP-OCRv5 Mobile",
  "v6-tiny": "PP-OCRv6 Tiny",
  "digits-crnn": "Custom numeric model (Experimental)",
};

const CSS = `
html, body { height: 100%; }
body.embed { margin: 0; padding: 0; overflow: hidden; background: #000; color: #f3f4f6; font: 15px system-ui, sans-serif; }
body.embed > *:not(#embedRoot):not(script) { display: none !important; }
#embedRoot { position: fixed; inset: 0; display: flex; flex-direction: column; background: #000; }
#eHead { display: flex; align-items: center; gap: 8px; padding: 6px 8px; background: #111827; min-height: 48px; }
#eHead b { font-size: 17px; }
#eState { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 14px; }
#eState[data-s="live"] { color: #4ade80; } #eState[data-s="loading"], #eState[data-s="wait"] { color: #fbbf24; } #eState[data-s="error"] { color: #f87171; }
#embedRoot button { min-width: 44px; min-height: 44px; font: inherit; border: 1px solid #4b5563; background: #1f2937; color: #f9fafb; border-radius: 8px; }
#embedRoot button:focus-visible, #embedRoot select:focus-visible, #embedRoot input:focus-visible { outline: 3px solid #93c5fd; outline-offset: 1px; }
#eBox { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #000; }
#eBox #stage { margin: 0; flex: none; }
#eHint { color: #9ca3af; text-align: center; padding: 16px; }
#eFoot { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; padding: 6px 10px; background: #111827; font-size: 14px; }
#eFoot output { font-size: 24px; font-weight: 800; color: #4ade80; min-width: 2ch; }
#eFoot .sp { flex: 1; } #eFoot .dim { color: #9ca3af; font-size: 13px; }
#eToast { position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 8; background: rgba(120, 53, 15, .92); color: #fff; padding: 6px 10px; border-radius: 8px; font-size: 13px; }
#eSet { position: absolute; inset: 0; z-index: 9; background: rgba(0, 0, 0, .35); }
#eSet::before, #eSet::after { content: ""; position: absolute; background: rgba(255, 255, 255, .85); }
#eSet::before { left: 50%; top: 0; bottom: 0; width: 2px; } #eSet::after { top: 50%; left: 0; right: 0; height: 2px; }
#eSet .q { position: absolute; width: 50%; height: 50%; display: flex; padding: 10px; font-weight: 800; letter-spacing: .04em; color: #fff; text-shadow: 0 1px 3px #000; background: transparent; border: 3px solid transparent; border-radius: 0; min-height: 0; }
#eSet .q[aria-pressed="true"] { background: rgba(34, 197, 94, .30); border-color: #22c55e; }
#eSet .q[data-i="0"] { left: 0; top: 0; align-items: flex-start; justify-content: flex-start; } #eSet .q[data-i="1"] { right: 0; top: 0; align-items: flex-start; justify-content: flex-end; }
#eSet .q[data-i="2"] { left: 0; bottom: 0; align-items: flex-end; justify-content: flex-start; } #eSet .q[data-i="3"] { right: 0; bottom: 0; align-items: flex-end; justify-content: flex-end; }
#ePanel { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(80%, 340px); max-height: 52%; overflow: auto; background: rgba(17, 24, 39, .96); border: 1px solid #4b5563; border-radius: 12px; padding: 10px; display: grid; gap: 8px; z-index: 2; }
#ePanel label { display: grid; gap: 3px; font-size: 13px; color: #d1d5db; }
#ePanel select, #ePanel input[type=text], #ePanel input[type=number] { min-height: 44px; font: inherit; background: #0b1220; color: #fff; border: 1px solid #4b5563; border-radius: 8px; padding: 0 8px; }
#ePanel .inline { display: flex; align-items: center; gap: 8px; } #ePanel .inline input[type=checkbox] { width: 24px; height: 24px; }
#ePanel details { border-top: 1px solid #374151; padding-top: 6px; } #ePanel details > summary { min-height: 36px; cursor: pointer; }
#ePanel details label { margin: 6px 0; }
#ePanel .done { background: #166534 !important; border-color: #22c55e !important; font-weight: 700; }
#eBox #hud { display: none; }
`;

export function initEmbed(api: EmbedApi): void {
  const { $ } = api;
  document.body.classList.add("embed");
  const style = Object.assign(document.createElement("style"), { textContent: CSS });
  document.head.append(style);
  if (localStorage.getItem("vision.beep") === null) api.beep.enabled = false; // the detection sound is optional: off until chosen

  const host = window.parent !== window ? window.parent : null;
  const post = (m: FromCamera) => host?.postMessage(m, location.origin);

  // ---- layout: header, picture, one line of numbers ----
  const root = Object.assign(document.createElement("div"), { id: "embedRoot" });
  root.innerHTML = `
    <div id="eHead"><b id="eName"></b><span id="eState" data-s="loading" role="status" aria-live="polite">Starting…</span>
      <button id="eGear" type="button" aria-label="Camera settings" title="Camera settings" aria-expanded="false">⚙</button>
      <button id="eClose" type="button" aria-label="Close camera" title="Close camera">✕</button></div>
    <div id="eBox"><div id="eHint">Waiting for the race…</div></div>
    <div id="eFoot"><span>Last BIB</span><output id="eLast">-</output><span>Detected <b id="eDet">0</b></span><span>Registered <b id="eReg">0</b></span><span class="sp"></span><span class="dim" id="eLink"></span></div>`;
  document.body.append(root);
  const box = root.querySelector<El>("#eBox")!;
  const stage = $<HTMLDivElement>("stage");
  box.append(stage);
  const q = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;

  // Fit the picture into the box without cropping, whatever the orientation.
  const fit = () => {
    const [w, h] = (stage.style.aspectRatio || "").split("/").map((n) => Number(n));
    if (!w || !h) return;
    const bw = box.clientWidth, bh = box.clientHeight;
    const k = Math.min(bw / w, bh / h);
    const W = `${Math.floor(w * k)}px`, H = `${Math.floor(h * k)}px`;
    if (stage.style.width !== W || stage.style.height !== H) { stage.style.width = W; stage.style.height = H; }
  };
  new ResizeObserver(fit).observe(box);
  new MutationObserver(fit).observe(stage, { attributes: true, attributeFilter: ["style"] });
  window.addEventListener("resize", fit);

  // ---- settings overlay: the crosshair over the live picture ----
  const setBox = Object.assign(document.createElement("div"), { id: "eSet", hidden: true });
  setBox.setAttribute("role", "dialog");
  setBox.setAttribute("aria-label", "Camera settings");
  const quads = QUADRANTS.map((qd, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "q"; b.textContent = qd.label;
    b.dataset.i = String(i);
    b.setAttribute("aria-pressed", "false");
    b.onclick = () => choose(qd.id === currentPosition() ? null : qd.id);
    return b;
  });
  const panel = document.createElement("div");
  panel.id = "ePanel";
  panel.innerHTML = `
    <label>Camera name <input id="eNameIn" type="text" maxlength="40" autocomplete="off" /></label>
    <label>Recognition model <select id="eModel"></select></label>
    <label>Second model, to compare (optional) <select id="eModelB"><option value="off">Off</option></select></label>
    <label class="inline"><input id="eBeep" type="checkbox" /> Beep on each validated crossing</label>
    <div id="eZoomSlot"></div>
    <details id="eAdv"><summary>Advanced</summary><div id="eAdvBody"></div></details>
    <button id="eDone" class="done" type="button">Done</button>`;
  setBox.append(...quads, panel);
  box.append(setBox);

  const modelSel = panel.querySelector<HTMLSelectElement>("#eModel")!, modelB = panel.querySelector<HTMLSelectElement>("#eModelB")!;
  for (const id of Object.keys(MODEL_SETS)) {
    if (import.meta.env.PROD && id === "digits-crnn") continue; // not in the release archive: trained on Windows system fonts, licence not cleared
    const label = MODEL_LABEL[id] ?? MODEL_SETS[id as keyof typeof MODEL_SETS].label;
    modelSel.add(new Option(label, id));
    modelB.add(new Option(label, id));
  }
  // Zoom and the engine's own advanced controls move into the overlay: the normal picture shows none of them.
  const zoomRow = Object.assign(document.createElement("label"), { innerHTML: "Zoom " });
  zoomRow.append($("zoom"), $("zoomKind"));
  panel.querySelector("#eZoomSlot")!.append(zoomRow);
  const adv = panel.querySelector("#eAdvBody")!;
  const advRows: [string, string][] = [["strategy", "Frame strategy"], ["objects", "Rider detector"], ["localizer", "Plate search"], ["charset", "Characters"], ["backend", "Backend"], ["side", "Detection size"], ["fps", "OCR frames per second"], ["reads", "Reads to confirm"], ["conf", "Minimum confidence"]];
  for (const [id, text] of advRows) {
    const l = Object.assign(document.createElement("label"), { textContent: text });
    l.append($(id));
    adv.append(l);
    const saved = localStorage.getItem(`vision.adv.${id}`);
    if (saved !== null) $<HTMLInputElement>(id).value = saved;
    $(id).addEventListener("change", () => localStorage.setItem(`vision.adv.${id}`, $<HTMLInputElement>(id).value));
  }
  // The harness fills the model list itself for its own selects; the embedded choices are the three named ones.
  const nameIn = panel.querySelector<HTMLInputElement>("#eNameIn")!, beepIn = panel.querySelector<HTMLInputElement>("#eBeep")!;

  const currentPosition = () => api.camera0.position;
  function choose(pos: string | null): void {
    const qd = QUADRANTS.find((x) => x.id === pos);
    localStorage.setItem("vision.cameraPosition", qd?.id ?? "");
    localStorage.setItem("vision.cameraRole", qd?.role ?? "front");
    $("camPos").value = qd?.id ?? "";
    $("camRole").value = qd?.role ?? "front";
    $("linkEvidence").checked = (qd?.role ?? "front") === "front";
    paintQuadrants();
  }
  function paintQuadrants(): void {
    quads.forEach((b, i) => { const on = QUADRANTS[i]!.id === currentPosition(); b.setAttribute("aria-pressed", String(on)); b.textContent = (on ? "✓ " : "") + QUADRANTS[i]!.label; });
  }

  let openedWith = "";
  const snapshot = () => [nameIn.value, modelSel.value, modelB.value, api.camera0.role].join("|");
  function openSettings(): void {
    nameIn.value = api.camera0.name;
    modelSel.value = $<HTMLSelectElement>("models").value;
    modelB.value = $<HTMLSelectElement>("modelB").value;
    beepIn.checked = api.beep.enabled;
    paintQuadrants();
    openedWith = snapshot();
    setBox.hidden = false;
    q("eGear").setAttribute("aria-expanded", "true");
    api.beep.unlock();
    nameIn.focus();
  }
  function closeSettings(): void {
    const name = nameIn.value.trim();
    if (name) localStorage.setItem("vision.cameraName", name);
    $<HTMLSelectElement>("models").value = modelSel.value;
    $<HTMLSelectElement>("modelB").value = modelB.value === modelSel.value ? "off" : modelB.value;
    localStorage.setItem("vision.model", modelSel.value);
    localStorage.setItem("vision.modelB", $<HTMLSelectElement>("modelB").value);
    api.beep.enabled = beepIn.checked;
    api.beep.save();
    setBox.hidden = true;
    q("eGear").setAttribute("aria-expanded", "false");
    q("eName").textContent = api.camera0.name;
    $("camName").value = api.camera0.name;
    if (snapshot() !== openedWith) api.start(); // a different model, name or position starts a fresh session; the old one stops safely
    q("eGear").focus();
  }
  q("eGear").onclick = () => (setBox.hidden ? openSettings() : closeSettings());
  panel.querySelector<HTMLElement>("#eDone")!.onclick = closeSettings;
  setBox.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Escape") closeSettings(); });
  q("eClose").onclick = () => { api.stop(); post({ type: "vision:close" }); };
  window.addEventListener("pagehide", () => api.stop());

  // ---- state ----
  let statusText = "Starting…", errorText = "", errorAt = 0, linkInfo: HeartbeatInfo | null = null, registered = 0, started = false, bibs: string[] = [];
  embedHooks.status = (t) => { statusText = t; };
  embedHooks.error = (m) => { errorText = m; errorAt = Date.now(); };
  embedHooks.heartbeat = (h) => { linkInfo = h; };
  embedHooks.registered = (c) => post({ type: "vision:crossing", crossing: c });

  // A start that fails (models slow to load on a busy phone, camera briefly busy) is retried by itself, up to 3 times, before an error is shown.
  let startFailures = 0, lastFailureAt = 0;
  function refresh(): void {
    const c = api.counts();
    if (started && !c.running && /^Error|did not start|stopped after/.test(statusText) && Date.now() - lastFailureAt > 4000) {
      lastFailureAt = Date.now();
      if (startFailures < 3 && !/denied|NotAllowed|Permission/i.test(statusText)) { startFailures++; api.start(); return; }
    }
    if (c.running) startFailures = 0;
    let s: [string, string] = ["loading", "Loading models…"];
    if (!started) s = ["wait", "Waiting for the race…"];
    else if (c.running) s = ["live", "● Live"];
    else if (/^Error|stopped after|Stopped/.test(statusText)) s = ["error", statusText.replace(/^Error: /, "Camera: ").split("\n")[0]!.slice(0, 80)];
    else if (/Ready/.test(statusText)) s = ["loading", "Opening the camera…"];
    const st = q("eState");
    st.dataset.s = s[0];
    st.textContent = s[1];
    q("eName").textContent = api.camera0.name;
    q("eLast").textContent = api.lastBib();
    q("eDet").textContent = String(c.detected);
    q("eReg").textContent = String(registered);
    const pending = api.queue.length;
    q("eLink").textContent = !linkInfo ? "" : linkInfo.limit ? "Camera limit reached for this licence" : linkInfo.status === 404 ? "VISION not available" : linkInfo.ok ? `Online${pending ? ` · ${pending} pending` : ""}${linkInfo.mode ? ` · ${linkInfo.mode.replace("_", " ")}` : ""}` : `Offline${pending ? ` · ${pending} pending` : ""}`;
    const hint = q("eHint");
    if (hint) hint.hidden = !stage.hidden;
    let toast = box.querySelector<HTMLElement>("#eToast");
    if (errorText && Date.now() - errorAt < 6000) {
      if (!toast) { toast = Object.assign(document.createElement("div"), { id: "eToast" }); toast.setAttribute("role", "status"); box.append(toast); }
      toast.textContent = errorText.slice(0, 140);
    } else toast?.remove();
  }
  setInterval(refresh, 500);

  // ---- messages from the app ----
  function applySettings(): void {
    const model = localStorage.getItem("vision.model") ?? "v5-mobile-en";
    $<HTMLSelectElement>("models").value = model in MODEL_SETS ? model : "v5-mobile-en";
    const b = localStorage.getItem("vision.modelB") ?? "off";
    $<HTMLSelectElement>("modelB").value = b in MODEL_SETS && b !== model ? b : "off";
    $<HTMLSelectElement>("strategy").value = localStorage.getItem("vision.adv.strategy") ?? "latest";
    $<HTMLSelectElement>("objects").value = localStorage.getItem("vision.adv.objects") ?? "yolox-nano";
    $<HTMLSelectElement>("side").value = localStorage.getItem("vision.adv.side") ?? "1280"; // a phone sends 720p or more: 960 cannot see plates at that size; the lab used 1536
    $("fps").value = localStorage.getItem("vision.adv.fps") ?? "8";
    $("debug").checked = true; // boxes, plates, validated numbers and the line are the normal picture
    $("debug").dispatchEvent(new Event("change"));
    api.overlay.setDebug(true);
    $("camRole").value = api.camera0.role;
    $("camPos").value = api.camera0.position;
    $("linkEvidence").checked = api.camera0.role === "front";
  }

  function onMessage(e: MessageEvent): void {
    if (e.origin !== location.origin || e.source !== host || !isToCamera(e.data)) return;
    const m = e.data as ToCamera;
    if (m.type === "vision:init") {
      bibs = m.bibs;
      if (!localStorage.getItem("vision.cameraName")) {
        let n = 1;
        while (m.usedNames.includes(`CAM${n}`)) n++;
        localStorage.setItem("vision.cameraName", `CAM${n}`);
      }
      $("camName").value = api.camera0.name;
      $("linkRace").value = m.raceUuid;
      localStorage.setItem("vision.raceId", m.raceUuid);
      if (m.link) { $("linkUrl").value = m.link.baseUrl; sessionStorage.setItem("vision.token", m.link.token); }
      $("startList").value = m.bibs.join(", ");
      applySettings();
      if (!started) { started = true; api.start(); void api.sync(); }
    } else if (m.type === "vision:riders") {
      bibs = m.bibs;
      api.setStartList(bibs);
    } else if (m.type === "vision:token") sessionStorage.setItem("vision.token", m.token);
    else if (m.type === "vision:result") { if (m.outcome === "registered") registered++; }
  }
  window.addEventListener("message", onMessage);
  // The access token is short-lived: ask the app for a fresh one every few minutes, and when the server refused the old one.
  setInterval(() => post({ type: "vision:needToken" }), 4 * 60_000);
  post({ type: "vision:ready" });
  void bibs;
}
