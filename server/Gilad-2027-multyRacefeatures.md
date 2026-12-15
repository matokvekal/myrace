# Feature: Race Archive, Filtering and Schedule Navigation

## 1. Objective

Improve race organization and navigation for commissaires, organizers and regular users.

The application must support hundreds of past and upcoming races while maintaining its current minimal UI/UX.

This is a future feature specification. **Do not implement it now.**

## 2. Home Page

Maintain the existing race cards, visual design and navigation. Divide the home page into three sections.

### 2.1 Live & Upcoming Races

- Display only LIVE and upcoming races.
- Display LIVE races first.
- Sort upcoming races by scheduled date, nearest first.
- Preserve the existing horizontal scrolling.
- Support hundreds of scheduled races without performance degradation.

### 2.2 Past Races

- Display past races created by the user or in which the user participated.
- Group races by year and month.
- Default sorting: newest first.
- Preserve the existing race card design.
- Display expired races that were not officially finished with a `NOT FINISHED` indicator.
- Allow users to access and share historical race results using the existing sharing mechanism.

### 2.3 Downloaded Races

- Display other races downloaded or saved by the user.
- Preserve existing download and offline functionality.
- Allow users to access and share old downloaded races using existing rules.
- Avoid duplicate race cards within each section.

## 3. Global Race Filter

Add one small filter icon to the home page header.

Do not add permanent search fields, dropdowns or filtering controls to the home page.

Clicking the icon opens a compact modal.

### 3.1 Section Selection

Provide three selectable toggle buttons:

- Live & Upcoming
- Past Races
- Downloaded Races

Allow selecting one or more sections. All three are selected by default.

### 3.2 Search and Filters

- Search by full or partial race name.
- Year.
- Month.
- Race discipline/type, using existing supported types.
- Sort by date or race name.
- Support Hebrew and English search.

Search and filtering must work across the complete relevant race collection, not only currently loaded cards.

### 3.3 Filter Actions

- Apply filters.
- Reset filters.
- Close without applying changes.
- Visually indicate an active filter on the home page filter icon.

## 4. Schedule Navigation

Extend the existing Schedule screen to support navigation between multiple races.

This is race-based navigation, not a calendar.

### 4.1 Navigation Controls

- Previous and next arrows.
- Horizontal swipe support on mobile.
- Display the selected race name and scheduled date.
- Display a compact position indicator, such as `2 of 5`.
- Disable navigation arrows when no previous or next race exists.

### 4.2 Race Selection

- Default to the currently active race.
- If no race is active, select the nearest upcoming race.
- When opening a specific race, preserve that race as the selected race.
- Allow navigation backward to past races.
- Skip dates without races.

### 4.3 Multiple Races on the Same Day

Each race must have its own independent Schedule.

For example:

| Date     | Race                | Schedule |
| -------- | ------------------- | -------- |
| Friday   | XCO Championship    | Page 1   |
| Friday   | XCM Championship    | Page 2   |
| Saturday | Gravel Championship | Page 3   |

Navigation must use `raceId`, not the date as a unique identifier.

Sort races chronologically by scheduled date and start time, with deterministic ordering when both are identical.

### 4.4 Race Isolation

When navigating between races:

- Load the correct race data and waves.
- Never display data belonging to the previous race.
- Prevent stale API responses from overriding the currently selected race.
- Preserve existing race-specific actions and permissions.
- Do not modify the existing wave schedule functionality.

## 5. Performance and Scalability

Design for users with 100–1,000+ races.

- Use pagination, lazy loading or virtualization where appropriate.
- Avoid loading full rider and result data for every race card.
- Load detailed race data only when required.
- Preserve existing offline capabilities.
- Avoid unnecessary polling of historical races.
- Support efficient searching across all accessible races.

## 6. UI/UX Requirements

- Keep the home page minimal.
- Reuse existing components, colors, icons and race cards.
- Maintain mobile-first and desktop compatibility.
- Avoid additional permanent toolbars.
- Do not introduce a calendar view.
- Do not create unnecessary new management screens.

## 7. Restrictions

- Do not redesign the application.
- Do not change roles, permissions or authentication.
- Do not change race approval or result calculation logic.
- Do not change existing spectator links.
- Preserve the existing 24-hour LIVE window mechanism.
- Do not automatically finish or approve races.
- Maintain backward compatibility with existing races.

## 8. Implementation Process — Future

Before implementation:

1. Review the existing architecture, components, race store and APIs.
2. Identify reusable components and existing filtering capabilities.
3. Determine whether backend pagination or API changes are required.
4. Prepare an implementation plan and UI mockup.
5. Identify risks, edge cases and regression tests.
6. Present the proposal for approval before modifying code.

**Status: Planned feature — implementation requires explicit approval.**
