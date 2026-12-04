# COMMISSAIRE_SIMULATOR Implementation Plan

## Goal and boundaries

Build an independent Node.js/TypeScript/Playwright project that simulates race
workflows in COMMISSIRE through visible Chrome and real UI interactions only.
The existing `commissaire_simulator` database is used by the local application;
the simulator itself must not connect to PostgreSQL or call application APIs.

Do not implement until this plan is approved. Do not modify or restart
Production services. Preserve the existing untracked simulator files.

## Architecture

- Create a self-contained project under `tools/commissaire-simulator/`, with its
  own `package.json`, TypeScript config, Playwright config, source, fixtures,
  and output directory.
- Run headed Chromium (`headless: false`) and create an isolated browser context
  per scenario.
- Keep scenario orchestration, CSV validation, independent expected-results
  calculation, and reporting separate from browser page interactions.
- Use the existing application only as a UI target. Do not import its stores or
  race calculation code into the simulator.

## Local application and database isolation

- First verify the local COMMISSIRE backend is configured to use the existing
  `commissaire_simulator` database and that the local app is available.
- The application backend owns its database connection. The simulator must
  never read backend environment files, use a PostgreSQL driver, issue SQL, or
  mutate the database directly.
- The simulator connects only to a configured local TEST application URL.
  Require an explicit TEST target and positively verify the app's TEST identity
  before any scenario runs; refuse Production or an unverified target.
- Log in through the application UI with simulator-only credentials. Keep
  credentials outside source control and redact them from logs and reports.
- Verify persistence through the UI (for example, reload and find the race in
  My Races), not by querying PostgreSQL.

## CSV-driven scenarios

Use CSV files as test inputs, with a documented header and validation rules:

- `scenarios.csv`: scenario identifier, race name, location, date, and
  race-level settings.
- `riders.csv`: scenario identifier, bib, rider name, category, wave, and
  optional registration fields supported by the UI.
- `events.csv`: scenario identifier, ordered event time, event type, wave,
  rider bib where applicable, and event-specific values such as lap number.

Validate headers, required values, unique identifiers, rider/category/wave
references, and event ordering before launching the browser. Reject malformed
inputs with a clear scenario-level error.

## UI automation and race workflow

All setup and actions use visible UI controls, Playwright locators, and browser
navigation. Do not use direct HTTP requests, API clients, app-store imports,
page scripts that alter application state, or database access to arrange or
verify scenario state.

The smallest initial scenario:

1. Open the approved local TEST application.
2. Log in using the UI.
3. Create a uniquely named test race using the UI.
4. Verify it appears in My Races.
5. Reload and verify it remains listed.

After that scenario passes, extend the UI workflow:

1. Register/import synthetic riders from CSV through the UI.
2. Configure waves and start them through the UI.
3. Simulate event timing by scheduling visible UI actions from `events.csv`.
4. Record laps through the UI.
5. Apply DNS and DNF using the available UI actions.
6. Inspect LIVE during the race and Results after completion.

Use stable, user-visible labels and test IDs where available. Fail with a
specific step and screenshot when the expected control or state is missing.

## Independent expected-results calculation

Implement a pure TypeScript calculator over the input rows and scheduled
events. It must not import application race/ranking code. Define its rules
explicitly for wave starts, lap counts, DNS, DNF, finish status, and ordering.

Compare calculated expectations with values rendered in the UI, including
statuses, lap totals, finish order, and results. Configure timing tolerances per
scenario and report differences rather than silently normalizing mismatches.

## Reports and diagnostics

For each scenario, save:

- Pass/fail summary and the steps completed.
- Expected-versus-observed comparison and actionable mismatch details.
- Browser/test logs with credentials and sensitive values redacted.
- Screenshot on failure and Playwright trace for replay/debugging.

Write outputs under an ignored simulator results directory, organized by run
and scenario. Do not include credentials or production data in artifacts.

## Implementation phases and deliverables

1. **Foundation and safety gate**
   - Independent project skeleton and dependency scripts.
   - Local TEST URL configuration and positive TEST identity check.
   - Headed Chrome launch and UI-only interaction policy.
   - Deliverable: safe browser startup that refuses unverified targets.
2. **Smallest working scenario**
   - UI login, create race, My Races assertion, reload, and persistence
     assertion.
   - Deliverable: one passing end-to-end scenario before expanding scope.
3. **CSV-driven setup**
   - CSV schemas, validation, synthetic rider data, and UI registration/import.
   - Deliverable: race and riders driven entirely by validated fixtures.
4. **Race simulation**
   - Wave starts, scheduled laps, DNS/DNF, LIVE view, and Results assertions.
   - Deliverable: deterministic multi-wave UI scenario.
5. **Independent comparison**
   - Expected-results calculator and UI comparison with configured timing
     tolerances.
   - Deliverable: clear result diffs for each simulated race.
6. **Reporting and hardening**
   - Per-scenario reports, redacted logs, failure screenshots, and traces.
   - Deliverable: repeatable diagnostic artifacts and documented local run
     procedure.

## First implementation gate

Before creating the simulator project, verify that the local application's
backend reaches `commissaire_simulator` and that the UI is reachable. Then
implement and run only the smallest working scenario. Do not expand to rider,
wave, lap, or results simulation until that scenario passes and the user
approves further implementation.
