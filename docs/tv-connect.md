# TV Connect (1.2.1-rc.38, TASK-030)

A smart TV opens `commissaire.us/tv`, shows a six-digit code and a QR; a phone connects it to a **published** race; the
TV opens the existing TV view. Off unless the API has `TV_CONNECT_ENABLED=true`.

## Parts
- TV page: `public/tv/index.html` (standalone, ES5, no libraries). `/TV` and app-served `/tv` redirect to it.
- API: `server/src/tv/{store,routes}.ts`. Sessions in memory (one API process; a restart shows "Connection expired").
  No database change.
- Phone: **Watch on TV** on the public race page; **Connect to TV** in SCHEDULE → Manage and INFO; `/tv/pair` for the
  phone's own camera app (needs a signed-in account or a public race viewed in the last 12 h, else homepage).
- Paired TV: `/share/<token>?view=tv&connected=1`.

| API (`/api/v1/tv`) | |
|---|---|
| `GET /config` | `{enabled}` |
| `POST /sessions` | new TV session: token, code, QR |
| `GET /sessions/:token/events` | SSE: `pairing-code`, `paired`, `expired` |
| `GET /sessions/:token/status` | polling fallback (5 s ± 0.5), memory only |
| `POST /pair` | `{raceId, code}` or `{raceId, qr}`, no account |

## Background video
`public/tv/bg-v1.mp4` (720p H.264 Main 3.1, no audio, 9.25 s seamless loop, 2.2 MB) over the still `bg-v1.jpg`, on the
pairing, expired and "No active race" screens only. Downloaded once into memory (blob), so looping sends nothing. Where
that or the codec is unsupported the image stays. A new video needs a new file name (`bg-v2`): caches keep the old one.

## Limits
Code 60 s, session 120 s (never extended), heartbeat 30 s, one SSE connection per session, 1,000 sessions, 20 per
address, 30 new per minute per address, 20 failed pairing attempts per address per 10 min. Settings:
`TV_MAX_SESSIONS`, `TV_MAX_PER_IP`, `TV_CREATE_RATE_LIMIT`.

## Quiet TV (connected=1)
No requests once the race is finished, or unpublished / deleted ("No active race"). A race nobody has started waits on
a local timer until 1 h before its start. A race never finished stops 24 h after its start (existing rule).

## Production
- `.env`: `TV_CONNECT_ENABLED=true`, restart `server-commissaire`. No migration.
- Nginx: no change needed (`X-Accel-Buffering: no`; 30 s heartbeat under the 60 s read timeout). Check: `/tv` serves
  the pairing page (`try_files $uri $uri/`), and the worker's connection and open-file limits fit the expected TVs
  (each waiting TV = 2 Nginx connections, 1 API socket); lower `TV_MAX_SESSIONS` if not.
- Rollback: set `TV_CONNECT_ENABLED=false` and restart (buttons disappear, API answers 404).

## Known limitations
- The pairing page is for old browsers, but the race screen is the app (Chromium 87+, LG webOS 22 or newer expected);
  older TVs are warned. **Not yet tried on a real LG TV, iPhone or Android phone.**
- On a finished race a connected TV does not pick up a later approval or amendment until refreshed.
- A start moved earlier while a TV sleeps is noticed only 1 h before the old start.
- Anyone who guesses a live code (1 in 1,000,000 per waiting TV) could put another public race on that TV.

## Tests
`server/test/tv-connect.test.ts`, `server/test/db/tv-connect.test.ts`, `tests/tv-connect.spec.ts`,
load: `server/scripts/tv-load-test.mjs` (local only).
