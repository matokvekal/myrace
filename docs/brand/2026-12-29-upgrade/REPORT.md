# Brand identity replacement (TASK-039), 2026-12-29

Branch `feature/brand-identity`, on top of 1.2.1-rc.46. Not pushed, merged, deployed or versioned.
Source: `COMMISSAIRE-Apple-brand-kit.zip` (owner). Before / after: `app.jpg`, `signin-results-print.jpg`, `tv.jpg`.

## Files
- Added: `public/brand/logo-transparent.png`, `logo-white.png`, `icon.png` (kit `icon-128.png`).
- Replaced: `public/favicon.ico`, `favicon-32.png`, `pwa-192.png`, `pwa-512.png` (kit files, unchanged);
  `apple-touch-icon.png` and `pwa-maskable-512.png` (the kit icon placed on a white square: the kit has only
  transparent icons, which iOS shows on black, and no maskable one).
- Removed: `public/favicon.svg` (old art; the kit has no SVG).
- Code: `BrandLogo` (+css), arcade top bar, both My Races headers, public results header, sign-in, landing hero,
  TV pairing page, TV "No active race", both TV board layouts, bumpers, printed race QR and table reports,
  install prompt, `index.html`, `manifest.json`, `sw.js` (cache v8), one service-worker test (cache name).

## Where each asset is used
- Full logo (transparent on light, white-background file on dark): sign-in, landing, TV board (Classic layout),
  TV pairing and "No active race", bumpers, printed pages.
- Compact icon: app headers, side drawer, public results, TV board (Modern layout, name printed beside it).

## Verification
- Typecheck, lint (0 errors), 1344 unit tests (two failed on the first run: stale generated theme rules,
  rebuilt with `npm run modern:skin`; one timeout under load, passed alone).
- Browser: 55 spec files in two halves: 92 passed / 6 skipped, then 97 passed / 9 skipped / 1 failed.
  The failure (`simulator.spec.ts`, the dev server did not deliver `boot.tsx`) passed 4/4 when rerun alone.
- Production build (`VITE_SERVER_URL=/`).
- Installed app moving from the live rc.46 build to this one (Chromium, production-like cache headers):
  new icons and logos cached, local storage and IndexedDB kept, no installability errors, `/` and `/main` open offline.
- Not tested: a real iPhone or Android phone, a real smart TV, paper printing.

## Missing or weak assets (none were invented)
1. No horizontal logo (icon + name on one line): app headers now show the icon only, without the name.
2. No vector (SVG) logo; the full logo is 447x363 px, soft in large print (about 126 dpi at 90 mm).
3. No dark-background version: dark surfaces show the logo on a white tile.
4. The compact icon is a different drawing from the full logo (flat podium, no riders).
5. No maskable or opaque icon (derived as above).

## Limits
- An iPhone home-screen icon is fixed when the app is added: existing iPhone installs keep the old icon until
  re-added. Nothing forces that, and nobody is signed out. Android updates the icon on its own schedule.
- The admin and Studio pages show a text title, not a logo; unchanged. There is no separate splash screen (the phone
  builds it from the icon and manifest). No email template carries a logo.
- Unused old art is still in the repository (`public/brand/*.svg`, `public/logo*.png`, TV shields SVG) for rollback.
- The full logo adds about 390 KB of precached images.

## Rollback
`git revert <branding commit>`, then raise `CACHE_VERSION` in `public/sw.js` (v9) before releasing, so installed apps
pick the old files up. No data, database or API step.
