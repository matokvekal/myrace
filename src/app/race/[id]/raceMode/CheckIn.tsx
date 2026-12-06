import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Pencil, UserRoundPlus } from "lucide-react";
import styles from "./checkIn.module.css";
import { CategoryProps, RiderProps } from "@/types/types";
import useRiderStore from "@/stores/ridersStore";
import useUIStore from "@/stores/uiStore";
import StatusModal from "../../components/modals/StatusModal";
import QuickAddRider, { canAddRider } from "./QuickAddRider";
import Icons from "@/constants/Icons";
import { recordRaceEvent } from "@/services/cloud/raceEvents";
import { canForRace } from "@/services/cloud/permissions";
import { logCheckInChange } from "@/stores/checkInChangesStore";
import { canOnScreen } from "@/services/live/liveBridge";
import { riderInCategory } from "../schedule/Schedule";
import { useAppearance } from "@/stores/appearanceStore";
import { useCheckInLayout } from "@/stores/checkInLayoutStore";
import { PlateRider, TileRider, type RiderViewProps } from "./checkInModern/RiderViews";
import modernStyles from "./checkInModern/checkInModern.module.css";

interface Props {
  raceUuid: string;
  waveNum: number;
  categories: CategoryProps[];
  /** Start slots of this wave (startTime → categories). Each becomes a bordered block. */
  slots?: Map<string, CategoryProps[]>;
}

type SortKey = "standing" | "bib" | "name";

/** Sort choice survives tab switches for this working session. */
const SORT_SESSION_KEY = "commissaire.checkinSort";
const loadSort = (): SortKey => {
  try {
    const v = sessionStorage.getItem(SORT_SESSION_KEY);
    return v === "bib" ? "bib" : v === "name" || v === "first" ? "name" : "standing";
  } catch {
    return "standing";
  }
};

const catKey = (c: CategoryProps) => `${c.name}::${c.subCategory ?? ""}`;
const standingOf = (r: RiderProps): number | null => r.standing ?? r.position_start ?? null;

const CheckIn: React.FC<Props> = ({ raceUuid, waveNum, categories, slots }) => {
  const { riders, getRiders, updateRider, patchRiders } = useRiderStore();
  const { openModal } = useUIStore();
  const [search, setSearch] = useState("");
  // Presentation only: Classic rows, or Modern as Bib Plates / Bib Grid. Same data, rules and actions for all.
  const modern = useAppearance((s) => s.appearance) === "modern";
  const layout = useCheckInLayout((s) => s.layout);
  // Check-In is always grouped by category, as a list (no filter / whole-wave / card modes).
  const filterCat = "all" as string;
  const [selectedRider, setSelectedRider] = useState<RiderProps | null>(null);
  const viewMode = "list" as "list" | "cards";
  const [sortKey, setSortKeyState] = useState<SortKey>(loadSort);
  const setSortKey = (k: SortKey) => {
    setSortKeyState(k);
    try { sessionStorage.setItem(SORT_SESSION_KEY, k); } catch { /* preference only */ }
  };
  const [toolsOpen, setToolsOpen] = useState(false);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const sortScope = "category" as "category" | "wave";
  const [editingBibId, setEditingBibId] = useState<number | null>(null);
  const [bibDraft, setBibDraft] = useState("");
  const [bibError, setBibError] = useState("");
  const [savedBibId, setSavedBibId] = useState<number | null>(null);
  // 0.3.3: name correction before GO (judges: the race-scoped riders.update, never Create)
  const [nameEdit, setNameEdit] = useState<{ id: number; firstName: string; lastName: string } | null>(null);
  const [nameError, setNameError] = useState("");

  useEffect(() => { getRiders(raceUuid); }, [raceUuid, getRiders]);

  const slotList: [string, CategoryProps[]][] = slots && slots.size > 0
    ? [...slots.entries()]
    : [["", categories]];

  const waveRiders = riders.filter(
    (r) => r.raceUuid === raceUuid && categories.some((c) => riderInCategory(r, c))
  );

  const q = search.trim().toLowerCase();
  const filtered = waveRiders.filter((r) => {
    if (filterCat !== "all" && r.category !== filterCat) return false;
    return (
      !q ||
      r.firstName.toLowerCase().includes(q) ||
      r.lastName.toLowerCase().includes(q) ||
      String(r.bibNumber).includes(q)
    );
  });

  const compare = (a: RiderProps, b: RiderProps) => {
    const dir = sortDir === "asc" ? 1 : -1;
    if (sortKey === "name") {
      const n = a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);
      return n * dir;
    }
    if (sortKey === "bib") return (a.bibNumber - b.bibNumber) * dir;
    // standing: riders with no standing always go last; fall back to bib
    const sa = standingOf(a);
    const sb = standingOf(b);
    if (sa == null && sb == null) return a.bibNumber - b.bibNumber;
    if (sa == null) return 1;
    if (sb == null) return -1;
    return (sa - sb) * dir || a.bibNumber - b.bibNumber;
  };

  const catColorOfRider = (rider: RiderProps) =>
    rider.color ??
    categories.find(
      (c) => c.name === rider.category && (c.subCategory ?? null) === (rider.subCategory ?? null)
    )?.color ??
    "#63a6fc";

  const catNames = [...new Set(waveRiders.map((r) => r.category))].sort();

  const recordCheckin = (rider: RiderProps, checked: boolean) =>
    recordRaceEvent({
      raceUuid,
      riderId: rider.id,
      bibNumber: rider.bibNumber,
      eventType: "RIDER_CHECKIN",
      payload: { riderLocalId: rider.id, riderPatch: { checked } },
    });

  const isRaceActive = categories.some(
    (c) => c.status === "running" || c.status === "finished"
  );

  // A late entry seen at Check-In: same form and rules as CREATE > Riders.
  // `undefined` = closed, `null` = open with the category picker.
  const [addFor, setAddFor] = useState<CategoryProps | null | undefined>(undefined);
  const canAdd = !isRaceActive && canAddRider(raceUuid);
  // Bib and name edits = rider management (riders.update), only before this wave's GO.
  const canEditRiders = !isRaceActive && canOnScreen(raceUuid, "riders", "update");
  const addBtn = (cat: CategoryProps | null, label: string) =>
    canAdd ? (
      <button
        type="button"
        className={styles.catAddBtn}
        aria-label={label}
        title={label}
        data-testid={cat ? `checkin-add-${cat.name}` : "checkin-add-rider"}
        onClick={() => setAddFor(cat)}
      >
        <UserRoundPlus size={16} aria-hidden="true" />
      </button>
    ) : null;

  const toggleCheck = (rider: RiderProps) => {
    if (!canForRace(raceUuid, "CHECKIN_RIDER")) return;
    const checking = !rider.checked;
    updateRider({
      ...rider,
      checked: checking,
      ...(checking && rider.status === "DNS" ? { status: "standing" as const } : {}),
    });
    void recordCheckin(rider, checking);
  };

  /**
   * Check in every rider currently shown, in a SINGLE store write.
   *
   * This used to loop `updateRider` + `recordRaceEvent` per rider, which meant
   * three IndexedDB round-trips each (rider write, `persist` re-writing the
   * whole array, event write). On a real start list that froze the screen and
   * a stale in-flight `getRiders` could land mid-flood and revert the ticks.
   * Keep it batched: one `patchRiders`, then drain the event log serially in
   * the background so it never competes with the UI write.
   */
  const checkAll = async () => {
    if (!canForRace(raceUuid, "CHECKIN_RIDER")) return;
    const unchecked = filtered.filter((r) => !r.checked && !["DNS", "DNF", "DSQ"].includes(r.status));
    if (unchecked.length === 0) return;

    const checkedIn = unchecked.map((r) => ({ ...r, checked: true }));
    await patchRiders(checkedIn);

    void (async () => {
      for (const r of checkedIn) {
        try {
          await recordCheckin(r, true);
        } catch (e) {
          console.warn("Check-in event not logged for bib", r.bibNumber, e);
        }
      }
    })();
  };

  const allAccountedFor = filtered.length > 0 && filtered.every(
    (r) => r.checked || ["DNS", "DNF", "DSQ"].includes(r.status)
  );

  const handleStatusChange = (status: any) => {
    if (!selectedRider) return;
    // Write over the rider as it is now (the menu may have been opened before a
    // check-in), with the same rule as the one-tap DNS: a DNS rider never takes
    // the line, so they can't stay checked in. DNF / DSQ riders did start, so
    // their check-in stands; going back to a racing status never re-checks.
    const current = riders.find((r) => r.id === selectedRider.id) ?? selectedRider;
    if (status === "DNS" && !canForRace(raceUuid, "MARK_DNS")) return;
    updateRider({ ...current, status, ...(status === "DNS" ? { checked: false } : {}) });
    if (status !== current.status) {
      logCheckInChange(raceUuid, {
        kind: "status",
        wave: waveNum,
        rider: current,
        text: `${current.status} → ${status}`,
        before: current.status,
        after: status,
      });
    }
  };

  // ── Edit bib ──
  const startEditBib = (rider: RiderProps) => {
    setEditingBibId(rider.id);
    setBibDraft(String(rider.bibNumber));
    setBibError("");
  };

  const cancelEditBib = () => {
    setEditingBibId(null);
    setBibError("");
  };

  const saveBib = async (rider: RiderProps) => {
    if (!canForRace(raceUuid, "CHECKIN_RIDER") || !canEditRiders) return;
    const bib = Number(bibDraft);
    if (!bibDraft.trim() || !Number.isInteger(bib) || bib <= 0) {
      setBibError("Enter a valid bib number");
      return;
    }
    if (bib === rider.bibNumber) {
      cancelEditBib();
      return;
    }
    const clash = riders.find((r) => r.raceUuid === raceUuid && r.id !== rider.id && r.bibNumber === bib);
    if (clash) {
      setBibError(`Bib ${bib} is already used by ${clash.lastName} ${clash.firstName}`);
      return;
    }
    // A rider handing in a new bib is standing at the desk — check them in too
    // (same DNS rule as toggleCheck: a checked-in rider can't stay DNS).
    const wasChecked = rider.checked;
    await updateRider({
      ...rider,
      bibNumber: bib,
      checked: true,
      ...(rider.status === "DNS" ? { status: "standing" as const } : {}),
    });
    if (!wasChecked) void recordCheckin({ ...rider, bibNumber: bib }, true);
    logCheckInChange(raceUuid, {
      kind: "bib",
      wave: waveNum,
      rider: { ...rider, bibNumber: bib },
      text: `Bib ${rider.bibNumber} → ${bib}`,
      before: rider.bibNumber,
      after: bib,
    });
    void recordRaceEvent({
      raceUuid,
      riderId: rider.id,
      bibNumber: bib,
      eventType: "RIDER_EDITED",
      payload: { riderLocalId: rider.id, riderPatch: { bibNumber: bib }, previousBib: rider.bibNumber },
    });
    setEditingBibId(null);
    setBibError("");
    setSavedBibId(rider.id);
    setTimeout(() => setSavedBibId((id) => (id === rider.id ? null : id)), 2500);
  };

  const saveName = async () => {
    if (!nameEdit || !canEditRiders) return;
    const current = riders.find((r) => r.id === nameEdit.id);
    if (!current) return setNameEdit(null);
    const firstName = nameEdit.firstName.trim();
    const lastName = nameEdit.lastName.trim();
    if (!firstName && !lastName) return setNameError("Enter a name");
    if (firstName === (current.firstName ?? "") && lastName === (current.lastName ?? "")) return setNameEdit(null);
    await updateRider({ ...current, firstName, lastName });
    // The store refuses (silently) what the role or the GO lock doesn't allow.
    const saved = useRiderStore.getState().riders.find((r) => r.id === current.id);
    if (saved?.firstName !== firstName || saved?.lastName !== lastName) return setNameError("You can't change this rider");
    logCheckInChange(raceUuid, {
      kind: "name",
      wave: waveNum,
      rider: { ...current, firstName, lastName },
      text: `${current.lastName} ${current.firstName} → ${lastName} ${firstName}`,
      before: { firstName: current.firstName, lastName: current.lastName },
      after: { firstName, lastName },
    });
    setNameEdit(null);
  };

  const renderBib = (rider: RiderProps, card = false) => {
    if (editingBibId === rider.id) {
      return (
        <span className={styles.bibEdit}>
          <input
            className={styles.bibInput}
            type="number"
            inputMode="numeric"
            autoFocus
            value={bibDraft}
            data-testid={`checkin-bibinput-${rider.bibNumber}`}
            onChange={(e) => { setBibDraft(e.target.value); setBibError(""); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void saveBib(rider);
              if (e.key === "Escape") cancelEditBib();
            }}
          />
          <button className={styles.bibSave} onClick={() => void saveBib(rider)} title="Save bib" aria-label="Save bib">✓</button>
          <button className={styles.bibCancel} onClick={cancelEditBib} title="Cancel" aria-label="Cancel">✕</button>
          {bibError && <span className={styles.bibError}>{bibError}</span>}
        </span>
      );
    }
    return (
      <span className={styles.bibWrap}>
        {!card && <span className={styles.bib}>{rider.bibNumber}</span>}
        {savedBibId === rider.id && <span className={styles.bibSaved}>✓ Saved</span>}
        {canEditRiders && (
          <button
            className={styles.bibEditBtn}
            onClick={() => startEditBib(rider)}
            title="Edit bib number"
            aria-label={`Edit bib ${rider.bibNumber}`}
            data-testid={`checkin-editbib-${rider.bibNumber}`}
          ><Pencil size={13} aria-hidden="true" /></button>
        )}
      </span>
    );
  };

  const renderRow = (rider: RiderProps, showCat = false) => {
    const hasStatus = ["DNS", "DNF", "DSQ"].includes(rider.status);
    const statusClass = rider.status === "DNS"
      ? styles.dnsBadge
      : rider.status === "DNF"
      ? styles.dnfBadge
      : rider.status === "DSQ"
      ? styles.dsqBadge
      : "";
    const st = standingOf(rider);
    return (
      <div
        key={rider.id}
        data-testid={`checkin-row-${rider.bibNumber}`}
        data-checked={rider.checked ? "yes" : "no"}
        data-status={rider.status}
        data-standing={st ?? ""}
        className={`${styles.row} ${rider.checked ? styles.checked : ""} ${hasStatus ? styles.out : ""}`}
      >
        <span className={styles.rowColorBar} style={{ background: catColorOfRider(rider) }} title={rider.category} />
        {renderBib(rider)}
        <span className={styles.who}>
          <span className={styles.name} dir="auto">
            {rider.lastName} {rider.firstName}
            {st != null && <span className={styles.standing} title="Standing">S{st}</span>}
            {canEditRiders && (
              <button
                className={styles.bibEditBtn}
                onClick={() => { setNameError(""); setNameEdit({ id: rider.id, firstName: rider.firstName ?? "", lastName: rider.lastName ?? "" }); }}
                title="Edit name"
                aria-label={`Edit name of #${rider.bibNumber}`}
                data-testid={`checkin-editname-${rider.bibNumber}`}
              ><Pencil size={13} aria-hidden="true" /></button>
            )}
          </span>
          {showCat && <span className={styles.cat} dir="auto">{rider.category}</span>}
        </span>
        <div className={styles.rowActions}>
          {!hasStatus && (isRaceActive ? (
            <span className={`${styles.actState} ${rider.checked ? styles.actIn : ""}`} title="Check-in locked">
              {rider.checked ? "✓ In" : "—"}
            </span>
          ) : (
            <button
              className={`${styles.checkCircle} ${rider.checked ? styles.checkCircleOn : ""}`}
              onClick={() => toggleCheck(rider)}
              aria-pressed={!!rider.checked}
              aria-label={rider.checked ? `Undo check-in #${rider.bibNumber}` : `Check in #${rider.bibNumber}`}
              data-testid={`checkin-check-${rider.bibNumber}`}
              title={rider.checked ? "Undo check-in" : "Check in"}
            >
              {rider.checked ? "✓" : ""}
            </button>
          ))}
          {/* Everything but the check itself lives in this menu, so the name keeps the room */}
          <button
            className={`${styles.statusBtn} ${statusClass}`}
            onClick={() => { setSelectedRider(rider); openModal("modalStatus"); }}
            aria-label={`${hasStatus ? `${rider.status}, status` : "Status"} for #${rider.bibNumber}`}
            title="Change status"
          >
            {hasStatus ? rider.status : "Status"}
            <ChevronDown size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  const renderCard = (rider: RiderProps) => {
    const hasStatus = ["DNS", "DNF", "DSQ"].includes(rider.status);
    const isChecked = rider.checked;
    const catColor = catColorOfRider(rider);
    const st = standingOf(rider);
    const tileBg = isChecked
      ? `linear-gradient(160deg, #3edda4, #2fcf95)`
      : hasStatus
      ? "#d0d8ea"
      : catColor;
    return (
      <div key={rider.id} className={`${styles.checkTile} ${hasStatus ? styles.checkTileOut : ""}`}>
        <span className={styles.tileCatStrip} style={{ background: catColor }} title={rider.category} />
        <div className={styles.checkTileInner} style={{ background: tileBg }}>
          <button
            className={styles.tileStatusTrigger}
            onClick={() => { setSelectedRider(rider); openModal("modalStatus"); }}
            title="Change status"
          >⋯</button>
          {isChecked && !hasStatus && <div className={styles.checkMark}>✓</div>}
          <div className={styles.checkTileBib}>{rider.bibNumber}</div>
          <div className={styles.tileName} dir="auto" title={`${rider.firstName} ${rider.lastName}`}>
            {rider.firstName} {rider.lastName}
          </div>
          <div className={styles.tileStanding}>S{st ?? "–"}</div>
          {hasStatus && <div className={styles.tileStatusBadge}>{rider.status}</div>}
          {renderBib(rider, true)}
        </div>
        <button
          className={styles.checkTileBtn}
          onClick={() => { if (!isRaceActive && !hasStatus) toggleCheck(rider); }}
          disabled={isRaceActive || hasStatus}
        >
          {isChecked ? "✓ Go Live" : "Go Live"}
        </button>
      </div>
    );
  };

  const openStatus = (rider: RiderProps) => {
    setSelectedRider(rider);
    openModal("modalStatus");
  };
  const startEditName = (rider: RiderProps) => {
    setNameError("");
    setNameEdit({ id: rider.id, firstName: rider.firstName ?? "", lastName: rider.lastName ?? "" });
  };

  const renderModern = (list: RiderProps[]) => {
    const View: React.FC<RiderViewProps> = layout === "grid" ? TileRider : PlateRider;
    return (
      <div className={layout === "grid" ? modernStyles.grid : modernStyles.plates} data-testid={`checkin-layout-${layout}`}>
        {list.map((r) => (
          <View
            key={r.id}
            rider={r}
            color={catColorOfRider(r)}
            standing={standingOf(r)}
            locked={isRaceActive}
            canEdit={canEditRiders}
            bibEditor={editingBibId === r.id ? renderBib(r) : null}
            saved={savedBibId === r.id}
            onToggle={() => toggleCheck(r)}
            onEditBib={() => startEditBib(r)}
            onEditName={() => startEditName(r)}
            onStatus={() => openStatus(r)}
          />
        ))}
      </div>
    );
  };

  const renderRiders = (list: RiderProps[], showCat = false) =>
    modern ? renderModern(list) : viewMode === "list" ? (
      <div className={styles.list}>{list.map((r) => renderRow(r, showCat))}</div>
    ) : (
      <div className={styles.cardGrid}>{list.map(renderCard)}</div>
    );

  const renderCategoryBlock = (cat: CategoryProps) => {
    const key = catKey(cat);
    const all = waveRiders.filter((r) => riderInCategory(r, cat));
    const shown = filtered.filter((r) => riderInCategory(r, cat)).sort(compare);
    const dns = all.filter((r) => r.status === "DNS").length;
    return (
      <div key={key} className={styles.catBlock} style={{ borderColor: cat.color ?? "#d5e4fb" }} data-part="cat">
        <div className={styles.catBlockHeader} data-part="cat-head">
          <span className={styles.catGroupBar} style={{ background: cat.color ?? "#63a6fc" }} />
          <span className={styles.catGroupName} dir="auto" data-part="cat-name">{cat.name}{cat.subCategory ? ` · ${cat.subCategory}` : ""}</span>
          <span className={styles.catGroupCount} data-part="cat-count">✓ {all.filter((r) => r.checked).length}/{all.length}</span>
          {dns > 0 && <span className={styles.catDnsCount}>{dns} DNS</span>}
          {addBtn(cat, `Add rider to ${cat.name}`)}
        </div>
        {shown.length > 0 ? (
          renderRiders(shown)
        ) : (
          <div className={styles.emptyCat}>{all.length === 0 ? "No riders yet" : "No riders match"}</div>
        )}
      </div>
    );
  };

  const renderSlot = ([time, cats]: [string, CategoryProps[]]) => {
    const visibleCats = cats.filter((c) => filterCat === "all" || c.name === filterCat);
    const slotRiders = waveRiders.filter((r) => cats.some((c) => riderInCategory(r, c)));
    const slotChecked = slotRiders.filter((r) => r.checked).length;
    return (
      <section key={time || "all"} className={styles.waveBlock} data-part="slot" data-testid={`checkin-wave-${waveNum}-${time}`}>
        <header className={styles.waveHeader} data-part="slot-head">
          <span className={styles.waveTitle}>
            Wave {waveNum}{time && time !== "TBD" ? ` · ${time}` : ""}
          </span>
          <span className={styles.waveCount}>✓ {slotChecked}/{slotRiders.length}</span>
          {sortScope !== "category" && addBtn(null, "Add rider")}
        </header>
        {sortScope === "category" ? (
          <div className={styles.waveBody} data-part="slot-body">{visibleCats.map(renderCategoryBlock)}</div>
        ) : (
          <div className={styles.waveBody}>
            {renderRiders(
              filtered.filter((r) => visibleCats.some((c) => riderInCategory(r, c))).sort(compare),
              true
            )}
          </div>
        )}
      </section>
    );
  };

  const sortOptions: { key: SortKey; label: string }[] = [
    { key: "standing", label: "Standing" },
    { key: "bib", label: "Bib" },
    { key: "name", label: "Name" },
  ];

  return (
    <div className={modern ? `${styles.container} ${modernStyles.root}` : styles.container}>
      {isRaceActive && (
        <div className={styles.raceLockBanner} data-part="lock">
          🏁 Race in progress — check-in locked. You can still change rider status.
        </div>
      )}
      {waveRiders.length > 0 && (
        <div className={styles.stickyBar} data-part="bar">
          <div className={styles.topLine}>
            <div className={styles.counts} data-part="counts">
              <span className={styles.countItem}><b>{waveRiders.length}</b> total</span>
              <span className={`${styles.countItem} ${styles.countIn}`}><b>{waveRiders.filter((r) => r.checked).length}</b> in</span>
              <span className={styles.countItem}>
                <b>{waveRiders.filter((r) => !r.checked && !["DNS", "DNF", "DSQ"].includes(r.status)).length}</b> left
              </span>
              {waveRiders.some((r) => r.status === "DNS") && (
                <span className={`${styles.countItem} ${styles.countDns}`} data-testid="checkin-dns-count"><b>{waveRiders.filter((r) => r.status === "DNS").length}</b> DNS</span>
              )}
            </div>
            {!allAccountedFor && !isRaceActive && (
              <button className={styles.checkAllBtn} onClick={checkAll} data-testid="checkin-check-all" data-part="check-all">
                ✓ Check All
              </button>
            )}
            <button
              className={`${styles.toolsBtn} ${toolsOpen || search ? styles.toolsBtnActive : ""}`}
              onClick={() => setToolsOpen((o) => !o)}
              aria-expanded={toolsOpen}
              data-testid="checkin-tools"
              data-part="tools-btn"
            >
              <img src={Icons.search} alt="" width={14} height={14} />
              {search ? `“${search}”` : sortOptions.find((o) => o.key === sortKey)?.label}
            </button>
          </div>

          {toolsOpen && (
            <div className={styles.toolsPanel}>
              <div className={styles.searchWrap}>
                <input
                  className={styles.search}
                  dir="auto"
                  autoFocus
                  placeholder="Search name or bib"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Enter") setToolsOpen(false); }}
                />
                {search && <button className={styles.clearBtn} onClick={() => setSearch("")} aria-label="Clear search">✕</button>}
              </div>
              <div className={styles.panelRow}>
                <span className={styles.sortLabel}>Sort</span>
                <div className={styles.scopeToggle}>
                  {sortOptions.map((o) => (
                    <button
                      key={o.key}
                      className={`${styles.scopeBtn} ${sortKey === o.key ? styles.scopeBtnActive : ""}`}
                      aria-pressed={sortKey === o.key}
                      onClick={() => setSortKey(o.key)}
                    >{o.label}</button>
                  ))}
                </div>
                <button
                  className={styles.dirBtn}
                  onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                  title={sortDir === "asc" ? "Ascending" : "Descending"}
                  aria-label={sortDir === "asc" ? "Ascending" : "Descending"}
                >{sortDir === "asc" ? "▲" : "▼"}</button>
              </div>
              <div className={styles.panelRow}>
                <button className={styles.doneBtn} onClick={() => setToolsOpen(false)}>Done</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* No riders yet: no toolbar or counts, just each category with its Add button */}
      <div className={styles.groupWrap}>{slotList.map(renderSlot)}</div>

      {nameEdit && createPortal(
        <div className={styles.addOverlay} onClick={() => setNameEdit(null)}>
          <div className={styles.addModal} role="dialog" aria-modal="true" aria-label="Edit rider name" onClick={(e) => e.stopPropagation()} data-testid="checkin-name-modal">
            <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12 }}>
              <strong>Edit name</strong>
              <input className={styles.bibInput} style={{ width: "100%" }} dir="auto" placeholder="First name" autoFocus
                value={nameEdit.firstName} data-testid="checkin-name-first"
                onChange={(e) => { setNameEdit({ ...nameEdit, firstName: e.target.value }); setNameError(""); }} />
              <input className={styles.bibInput} style={{ width: "100%" }} dir="auto" placeholder="Last name"
                value={nameEdit.lastName} data-testid="checkin-name-last"
                onChange={(e) => { setNameEdit({ ...nameEdit, lastName: e.target.value }); setNameError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter") void saveName(); }} />
              {nameError && <span className={styles.bibError} role="alert">{nameError}</span>}
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button className={styles.bibCancel} onClick={() => setNameEdit(null)} aria-label="Cancel">✕</button>
                <button className={styles.bibSave} onClick={() => void saveName()} aria-label="Save name" data-testid="checkin-name-save">✓</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {selectedRider && (
        <StatusModal
          rider={riders.find((r) => r.id === selectedRider.id) ?? selectedRider}
          onStatusChange={handleStatusChange}
          statuses={["DSQ", "DNS", "standing"]}
          onEditBib={modern && layout === "grid" && canEditRiders ? () => startEditBib(selectedRider) : undefined}
          onEditName={modern && layout === "grid" && canEditRiders ? () => startEditName(selectedRider) : undefined}
        />
      )}

      {addFor !== undefined &&
        createPortal(
          <div className={styles.addOverlay} onClick={() => setAddFor(undefined)}>
            <div className={styles.addModal} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} data-testid="checkin-add-modal">
              <QuickAddRider
                raceUuid={raceUuid}
                waveNum={waveNum}
                categories={categories}
                fixedCategory={addFor ?? undefined}
                essential
                onDone={() => setAddFor(undefined)}
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default CheckIn;
