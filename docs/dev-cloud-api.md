# localhost against the cloud API

`npm run dev` on http://localhost:3000 can use the existing cloud server. No local API or database.

## Setup (`.env.development.local`, git-ignored)

```
VITE_SERVER_URL=/
DEV_API_PROXY=https://commissaire.us
```

The app calls `/api/v1` and `/socket.io` on localhost, and the Vite dev server forwards them. This is needed because
the server's CORS list admits only `https://commissaire.us`; the server configuration is unchanged.

Start: `npm run dev`. Back to the local-only app: delete or rename the file and restart.

## What to expect

- Everything is real: accounts, races, publishing and judge invitations are stored in the cloud database, and the
  server sends real emails.
- Sign in with email and password. Google sign-in is not set up for localhost.
- Invitation links the server creates point to `https://commissaire.us`; to open one locally, replace that origin with
  `http://localhost:3000`.
- Public TV: take a published race's share link and use
  `http://localhost:3000/share/<token>?view=tv&layout=modern` (or `layout=classic`).
- Browser data (IndexedDB, localStorage) of localhost:3000 is kept. Older local-only races are not uploaded unless you
  choose "Save to server".
- Firebase Analytics is off on localhost.
- Playwright's local specs blank these settings; stop `npm run dev` before running them, or they reuse it.
