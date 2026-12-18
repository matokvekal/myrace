# VISION Connect (next milestone, NOT in the private beta release)

Up to four phones become cameras for one race without their own Google account or password, by scanning a QR code on the
owner's screen. Built on the TV Connect pairing pattern (`docs/tv-connect.md`, `server/src/tv/`). Design only: no code yet.

## Flow
1. The owner opens a race, VISION, **Add Camera**. The server creates a pairing offer: single use, valid 2 minutes, bound to
   (race, owner, slot CAM1…CAM4). The screen shows a QR and a six-digit code.
2. A phone scans the QR (or types the code on `/vision/pair`). The server consumes the offer (atomic `UPDATE … WHERE usedAt IS NULL`)
   and returns a **camera session**: an opaque random token, shown once, stored hashed (like trial links).
3. The phone opens the camera-only page. The owner's screen shows "CAM2 connected"; the owner can disconnect it at any time.

## Restricted camera session (the security core)
- A separate credential kind, **never** an account session: `requireAuth` rejects it everywhere except these routes:
  heartbeat, observation upload, mode read, evidence answer, assets ticket, rider list of THIS race (bibs only), end session.
  No races list, no profile, no contacts, no members, no admin, no other race, no names or personal data (bib numbers only).
- Bound to one race and one slot; expires with a hard limit (default 12 h, never extended) and on wave end/race finish;
  revoked at once by the owner (remote disconnect: the next heartbeat answers 401 and the page shows "Disconnected").
- The model ticket is issued to the session, not to a platform administrator, and only while the race's owner is still one and
  VISION is on for the race. Master switch `VISION_ENABLED` and `vision.maxCameras` still apply (a fifth camera is refused).
- Rate limits per session and per address; pairing attempts limited like TV Connect (20 failures per address per 10 minutes).

## What the paired phone shows
Live preview, camera name (CAM1–CAM4), position (FRONT LEFT, FRONT RIGHT, REAR LEFT, REAR RIGHT), model choice, zoom and audio,
the crossing line, detection and connectivity status. Nothing else: no navigation, no race data beyond bib numbers.

## Registration
The camera page already works as an input source: crossings go to the server through the same atomic path (one passage = one
lap, first write wins). The lap is registered by the **owner's race engine path** (policy.ts) for a paired camera, with
`source: "camera"` and the camera slot, never as a user.
Automatic wave transitions: the server tells each camera which wave is live (from race state), so no phone needs the app open.

## Needs before building
- Migration 026: `vision_pairings` (hash, raceUuid, slot, expiresAt, usedAt) and `vision_camera_sessions` (hash, raceUuid, slot,
  expiresAt, revokedAt). Additive, no foreign keys.
- Owner decision: server-side registration identity for camera sessions (a system "camera" actor in the audit) and the privacy
  notice for phones that film spectators (video never leaves the phone; only numbers and an on-request crop).
- Tests: pairing race (two phones, one QR), expiry, replay, revocation, cross-race token, route allow-list, fifth camera,
  wave transition, offline resume.
