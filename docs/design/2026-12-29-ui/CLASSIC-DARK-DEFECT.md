# Defect: Classic appearance, dark theme, My Races is unreadable

**Status:** fixed in rc.47 (`2f2bbcf`; the same fault in Modern, `6d7dec3`). Found 2026-12-29 while capturing screens.

**Where:** My Races (`/main`), Appearance = Classic, theme = Dark.

**What happens:** the page background stays light while the text switches to the light dark-theme ink.
The "My Races" and "Other Bike Races" headings are almost invisible, and the race name on the tile is
dark blue on a dark card.

**Reproduce:** side menu → Appearance → Classic, then theme Dark, then open My Races.
Captured by setting `data-theme="dark"` on `<html>`, which is what `hooks/useTheme.ts` does.
Not yet checked by hand on a phone.

**Scope:** seen on `feature/brand-identity`. The branding commit changes no theme colour rules.
Cause not investigated.
