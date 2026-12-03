# Advertising & broadcast branding

Shared advertising infrastructure for **Race TV** and the **mobile spectator page** (`/share/:token`).
Everything is **off by default**: with no configuration the screens are exactly as before (no element,
no space). There is no admin screen, no database or API change, no external SDK and no tracking yet —
this is the layer a future **Admin Advertising Manager** will feed.

Never in the judge interface (`src/app/race/**`, `src/app/main/**`) — enforced by a test.

## Modules and responsibilities

| Concern | Where | Notes |
|---|---|---|
| Race data & ranking | `shared/race/*`, `share/live/liveRanking.ts` | untouched; ads never read or change results |
| TV scene engine | `share/broadcast/core/*` | rotates scenes; unaware of ad selection |
| Ad model | `share/advertising/types.ts` | `Creative`, `Campaign`, `AdvertisingConfig`, `InterludeConfig`, `AdContext` |
| Placement registry | `share/advertising/placements.ts` | the 8 placements, their surface, kinds and size limits |
| Selection & scheduling | `share/advertising/select.ts` | pure: scope, priority, window, phase, surface, weight rotation, frequency |
| Safety | `share/advertising/safety.ts` | media / link validation, text cleaning |
| Creative rendering | `share/advertising/renderers.tsx` | one renderer per kind, `registerCreativeRenderer` |
| Config source | `share/advertising/source.ts` | `AdvertisingSource`, disabled default, dev demo resolver |
| Provider & slots | `AdvertisingProvider.tsx`, `AdSlot.tsx` | context, `AdScope`, `<AdSlot placement>`, `AdBoundary` |
| Commercial breaks | `interlude.ts` (pure), `AdInterlude.tsx` (hook + overlay) | state machine, preloading, yield rules |
| Preloading | `preload.ts` | image / video readiness with timeout |
| Commissaire branding | `share/branding/*` | bumpers / stings, `registerBumperRenderer` |

## Placements

| Id | Surface | Where it renders | Kinds |
|---|---|---|---|
| `TV_HEADER` | TV | `BroadcastHeader`, before the clock | logo, image, animation |
| `TV_SIDE` | TV | bottom-right above the footer, every TV view (`BroadcastView`) | logo, image, animation, text |
| `TV_TICKER` | TV | ticker lines AFTER the race facts (`core/ticker.ts`, auto mode) | text |
| `TV_FULLSCREEN` | TV | commercial break overlay (`AutoBroadcast`, auto mode) | image, video, animation, logo, text |
| `TV_RESULTS_SPONSOR` | TV | TV Results under the podium (category campaigns honoured) | logo, image, text |
| `TV_PARTNER_STRIP` | TV | Modern layout only: partner logo strip above the ticker (collapses when empty) | logo, image, text |
| `MOBILE_TOP` | mobile | between the page header and the tabs | logo, image, animation, text |
| `MOBILE_INLINE` | mobile | RACE tab after the active-wave strip; RESULTS after the first category | + video |
| `MOBILE_BOTTOM` | mobile | end of the page content | logo, image, animation, text |

There is no fullscreen placement on mobile (intrusive ads stay off). Sizes are limits per placement
(`maxWidth` / `maxHeight`: em on TV so they scale 1080p → 4K, px/% on mobile).

## Configuration model

```ts
AdvertisingConfig {
  enabled                 // central switch
  disabledPlacements      // per-placement switch
  rotationMs              // default rotation of a slot
  campaigns: Campaign[]
  interlude: InterludeConfig
}
Campaign {
  id, advertiser,
  partnerType?,           // federation | club | organizer | sponsor (label on Modern TV)
  scope: global | federation(federation) | race(raceUuid) | category(raceUuid, categoryUuid),
  placements, creatives,
  priority, weight,              // order inside a level / share of the rotation
  startsAt, endsAt,              // ISO or epoch ms
  allowedPhases,                 // before | running | between | finished
  minIntervalMs, maxPerHour      // display frequency / frequency limit (fullscreen airings)
}
Creative { id, kind: text | logo | image | video | animation, src, alt, text, href, durationMs,
           surface: tv | mobile (absent = both), animation: fade | pulse | slide | zoom }
```

Selection rules (`select.ts`): central switch → placement switch → campaign window → allowed phase →
scope match; then the **most specific level present wins** (category > race > federation > global) and
priority orders campaigns inside it; creatives must suit the placement's surface and kinds and pass the
safety check; campaigns rotate by weight. Videos are always muted.

Safety (`safety.ts`): media only https or same-site paths (`data:image/png|jpeg|gif|webp` for images only,
never svg, never `javascript:` or `//host`); links https or same-site, opened with
`rel="sponsored noopener noreferrer"`; text is plain text (React-escaped, never HTML), control characters
stripped, max 200 chars. An invalid creative is dropped; an invalid link is removed.

## Commercial breaks (interlude lifecycle)

```
BROADCAST ──interval elapsed + phase allowed + ad preloaded──▶ PRE-AD BUMPER ─▶ AD ─▶ POST-AD BUMPER ─▶ BROADCAST
```

- `InterludeConfig`: `intervalMs` (broadcast time between breaks), `adDurationMs` (a creative's
  `durationMs` wins), `maxDurationMs` (whole break cap), `preloadTimeoutMs`, `fullscreenPhases`
  (default `before | between | finished`), `preBumper` / `postBumper`, `enterMs` / `exitMs`.
- The break is an **overlay above the scene**. The scene engine keeps rotating with live data underneath,
  so returning to the race shows current standings, never an old snapshot. Ad rotation and scene rotation
  are independent.
- The next commercial is **preloaded** while the race is on screen; a creative that fails to load is
  skipped for the session. Advertisers alternate (`lastAired`); frequency limits count each airing.
- **Race information has priority.** From any break stage the race returns at once — skipping the post-ad
  bumper — when the phase is no longer allowed (a wave starts), the running waves change (critical event),
  the break exceeds `maxDurationMs`, or the media fails. A failed bumper is skipped.
- Breaks run in Race TV **auto mode** only; a view chosen by hand (Race / Results / Live) is never
  interrupted.

## Commissaire bumpers / stings (`share/branding/`)

Bumpers belong to Commissaire, not to advertisers. `BumperSpec { id, role: preAd | postAd | sting |
opening | closing, kind, durationMs, text?, logoSrc?, videoSrc?, enabled? }`.

- Renderers by `kind`: `css` (cube logo + "COMMISSAIRE TV" + optional line, one light CSS animation,
  static under reduced motion) and `video` (muted clip). Others — e.g. Lottie — plug in through
  `registerBumperRenderer(kind, Component)`; an unknown kind falls back to the CSS bumper.
- Defaults: pre-ad "We'll be right back", post-ad "Back to the race" (1.5 s each), scene sting
  "Commissaire TV" (`BroadcastConfig.sceneSting`, **off** by default). Final animation assets replace the
  specs later; nothing else changes. Colours follow the TV theme variables, so all themes work.

## Future Admin Advertising Manager

The admin produces an `AdvertisingConfig` and exposes it through a new `AdvertisingSource`
(`load({ raceUuid }) → Promise<AdvertisingConfig>`), selected in `resolveAdvertisingSource`. No spectator
or TV screen changes: they only place `<AdSlot placement=… />`. A source that fails to load leaves
advertising off. Placement capabilities for its editor come from `PLACEMENTS`.

## Development demo

`npm run dev`, then open a share link with `?ads=demo` (add `&view=tv` for Race TV). It shows all eight
placements, logos and text, an image ad, breaks every 30 s with both bumpers, advertiser rotation, and a
campaign restricted to non-running phases. The demo module is imported only behind
`import.meta.env.DEV`, so production builds don't contain it (verified: no demo strings in `dist`).

## Tests

`src/app/share/advertising/__tests__/`: selection (switches, window, phases, scope levels, surfaces,
kinds, weights), frequency limits and break picking, safety, the break state machine (sequence, no
bumpers, phase / critical / max-duration / media-failure yields), slots (empty = no DOM, rotation, broken
media, crashing renderer isolated), the live break sequence and a wave starting mid-ad, and boundaries
(no ads in the judge UI; no network, storage, scripts or HTML injection; demo only behind DEV).
