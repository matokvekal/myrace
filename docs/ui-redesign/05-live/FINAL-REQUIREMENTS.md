<!-- Owner's brief, 2026-12-05, verbatim. Do not edit. -->

# COMMISSAIRE — Screen 05 LIVE: Final UI/UX Requirements

## 1. Primary objective

LIVE registration is the most important functionality in COMMISSAIRE.

The objective is a professional sports officiating interface that improves speed, accuracy, readability and usability without compromising existing functionality.

This is a UI/UX redesign, not a rewrite of the race engine.

## 2. Approved Cards designs

The following file is the approved visual reference:

`E:/DEV2026/commissaire/race-pwa/docs/tmp/TMP_live-cards-preview.html`

Implement the actual designs faithfully, not merely their colors.

Keep all four Cards designs:

- A — Sunlight (default for Modern).
- B — Night.
- C — Metallic Plates.
- Original — existing design.

Preserve both existing Classic and PRO card skins.

Allow the judge to select the preferred design from:
- Main menu → Preferences → LIVE Cards Style.
- LIVE settings menu.

Persist the selection.

Classic appearance must retain its original default behavior.

## 3. Visual fidelity

Compare the approved mockups with the actual React implementation.

Preserve the approved:
- Card proportions.
- Typography.
- Spacing.
- BIB number sizes.
- Borders.
- Backgrounds.
- Color schemes.
- Screen density.
- Button positioning.

Do not replace the approved designs with simplified versions.

## 4. Rider cards — all dynamic states

The redesign must support every existing rider state, including states not visible in the original screenshots.

- Category-colored BIB numbers.
- Lap indicators and arrows.
- Green border indicating the rider's position/state.
- Bell indicator.
- Finish flag.
- Rider timer.
- Race timer.
- Registration feedback.
- Existing card locking and movement behavior.
- Movement of registered riders down the board.
- DNF, DSQ, DNS, LAPPED, PULLED and other existing statuses.
- Existing warning indicators.

Inspect the existing source code to understand the exact meaning and behavior of every indicator.

Do not change the underlying rules.

## 5. Double-tap rider details modal

Redesign the modal opened by double-tapping a rider card.

### During an active race

- Show rider BIB, name and category.
- Place DNF and DSQ prominently at the top.
- Do not display DNS for a rider whose wave has already started.
- Place secondary information, lap history and timing details under an expandable MORE section.
- Prioritize quick judging actions.
- Preserve existing permissions and confirmation requirements.
- Preserve other authorized UCI-related actions.

### After the race finishes

- Display lap history immediately.
- Display lap times and total time.
- Show existing rider information and classification.
- Preserve authorized result correction actions.

The modal must adapt to the rider's actual race and wave state.

## 6. Joker functionality

When Joker is enabled in Preferences, the judge must have immediate access to a clearly visible JOKER button.

- Fixed, accessible position in the LIVE toolbar.
- No additional menu required.
- One action to register an unidentified rider crossing the line.
- Preserve the original crossing timestamp.
- Preserve the existing Joker resolution workflow.
- Preserve LOG and undo functionality.
- Display unresolved Joker cards using the existing rules.
- Hide the button when Joker is disabled.

Investigate and correct the currently hidden Joker request control.

Do not create a new Joker engine.

## 7. Compact LIVE toolbar

Maintain a compact toolbar containing the existing relevant controls:

- Find.
- Filter.
- Joker, when enabled.
- LOG.
- A small plug icon for input plugins.

The toolbar must not consume unnecessary vertical space.

Maximize the screen area available for rider registration.

Preserve other existing controls according to their current visibility rules.

## 8. Input Plugins button

Replace the dedicated microphone entry button with a small plug icon.

Clicking the plug icon opens a compact INPUT PLUGINS menu.

The extensible menu will support:

- Audio / Microphone.
- Vision / Camera.
- RFID.
- External API.
- Future third-party integrations.

For the current release:

- Preserve the existing Audio functionality.
- Audio activation and settings are accessible through the Plugins menu.
- Preserve microphone permission handling and detected-number functionality.
- Display only available and authorized integrations in the operational menu.
- Do not add nonfunctional camera, RFID or API buttons to the main LIVE toolbar.

The plug icon should support a small indicator showing whether an input plugin is active or has a connection problem.

Do not create separate permanent toolbar buttons for every future integration.

## 9. Future Open Plugin Architecture

Document the future architecture separately from the UI redesign.

COMMISSAIRE should eventually support independent input plugins for:

- Voice recognition.
- Camera-based BIB recognition.
- RFID readers.
- Chip timing systems.
- Garmin/GPS integrations where technically supported.
- External APIs.
- Third-party and open-source plugins.

All input sources should eventually provide normalized rider events to a shared input gateway.

The existing race engine remains the authority for registration, validation, timing, lap counting and ranking.

Future architecture must support:
- Versioned plugin interfaces.
- Multiple simultaneous input sources.
- Device identification.
- Permissions and isolation.
- Duplicate detection.
- Offline buffering.
- Synchronization.
- Connection and device health monitoring.
- An open SDK for external developers.

Document this architecture and add it to the backlog.

Do not implement the future SDK or refactor the race engine as part of the current redesign.

## 10. LOG, Search, Filters and supporting screens

Redesign the entire LIVE workflow, not just the rider cards.

Include:

- Registration LOG.
- Undo registration.
- Find a rider.
- Search.
- Filters.
- Category selection.
- Rider information popup.
- Joker resolution.
- Finish Wave.
- Clear Board.
- Existing bottom controls and navigation behavior.
- All existing menus and dialogs.
- Warnings and confirmations.
- Synchronization indicators.
- Toast messages.
- Audio detected-numbers panel.
- Microphone permission dialogs.

Preserve RECAP and other controls according to existing visibility rules. Do not restore intentionally hidden functionality without approval.

All supporting components must match the selected visual style.

## 11. Keypad mode

Complete the approved Keypad designs.

- Preserve all five existing keypad variants.
- Preserve existing registration behavior.
- Maintain large, comfortable touch targets.
- Preserve all existing controls.
- Use the same compact Plugins entry point.
- Ensure that the timer, tabs and controls do not overlap.
- Support rapid consecutive registrations.

Do not introduce Cards-only functionality into Keypad without approval.

## 12. Professional UX requirements

Design for actual race conditions:

- Direct sunlight.
- Night conditions.
- One-handed smartphone operation.
- Two-handed operation.
- Tablets in portrait and landscape.
- Large numbers of riders.
- Multiple riders crossing the line within seconds.

Priorities:

1. Registration accuracy.
2. Registration speed.
3. Readability.
4. Efficient screen utilization.
5. Professional visual design.

Avoid accidental taps, unexpected layout changes and unnecessary animations.

Preserve intentional card movement exactly as implemented today.

## 13. Known issues to fix

- PRO race clock overlapping the Find button.
- Poor DNF and DSQ readability in Night.
- Invisible or low-contrast text.
- Oversized or wrapping toolbars.
- Header and tabs not matching the approved design.
- Supporting dialogs retaining inconsistent styling.
- Missing visible Joker entry when enabled.

Verify all fixes across supported screen sizes, languages and themes.

## 14. NON-NEGOTIABLE: preserve functionality

Do not break or rewrite:

- Registration engine.
- Race timing.
- Lap counting.
- Rider ordering.
- Existing gestures.
- Double-tap behavior.
- UCI rules.
- Ranking.
- Validation.
- Permissions.
- Offline operation.
- Synchronization.
- LOG and undo.
- Joker registration and resolution.

All four Cards designs and all Keypad variants must share existing business logic.

If a design conflicts with existing functionality, change the design, not the functionality.

## 15. Testing and acceptance criteria

Run functional and visual regression tests covering:

- All four Cards designs.
- Both existing card skins.
- All five Keypad variants.
- Rapid consecutive rider registrations.
- Card movement after registration.
- Green borders and lap indicators.
- Bell and finish flag.
- Double-tap rider actions.
- DNF and DSQ.
- Joker registration and resolution.
- LOG and undo.
- Search and filters.
- Audio through the Plugins menu.
- Switching styles without losing race state.
- Offline registration and synchronization.
- Hebrew RTL and English LTR.
- Light, Dark and Sun themes.
- Mobile and tablet layouts.

Investigate existing intermittent failures against the released baseline.

Do not hide real regressions by changing tests merely to make them pass.

## 16. Final deliverables

Provide:

1. A working local preview using the actual React application.
2. Side-by-side comparison with the approved mockups.
3. A complete functional and visual audit checklist.
4. Test results.
5. Known limitations.
6. Updated BACKLOG.md and CURRENT_STATE.md.
7. Separate documentation for the future Plugin SDK architecture.

Protect existing completed work with appropriate Git commits.

Do not interfere with other worktrees.

Do not publish or deploy until the implementation has been reviewed and functional equivalence has been verified.

**The approved design must be implemented faithfully, while preserving everything that makes COMMISSAIRE reliable during a real race.**
