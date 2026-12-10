# 0052. A persistent group panel on large windows

- Status: accepted
- Date: 2026-12-10
- Issue: #229

## Context

The wireframes of the [functional plan](../plan/functional.md) show a group as one view at a time, picked by tabs, with a right panel that opens on demand for a detail or the participants. On a large window this leaves most of the width empty while the user goes back and forth between the expenses and the balance. The maintainer asked, after trying the shell, for the expenses to stay in view there.

Rejected options: a wider single column (the same back and forth); two separate sets of URLs for large and smaller windows (a link would open differently, or not at all, on another device); hiding the collapsed panel behind a button in the header (the sidebar already collapses into a rail, and two behaviors for two side panes would have to be learned).

## Decision

On a large window (Tailwind `2xl` and above):

- The expenses of a group always show. Everything else of the group is in a panel on their right, with its own tabs: balance (default), stats, activity, participants and settings.
- The routes are those of the other widths. The route of a section picks the tab of the panel, the route of the expenses shows the balance, and `?panel=participants` shows the participants.
- An expense (`/groups/:groupId/expenses/new` and `/groups/:groupId/expenses/:expenseId`) takes the place of the tabs, and going back returns to the tab that was open.
- The panel is resized and collapsed like the sidebar, with the same separator, and the choice is kept in the browser storage: 32rem by default, between 24rem and 48rem, a rail of the tab icons when collapsed. A link to something the panel shows expands it for that visit without changing the choice.

Below `2xl` nothing changes: the sections are pages picked by tabs, or by the bottom bar on a phone, and the participants open in a dialog.

## Consequences

- Each screen of a group must work both as a page and in a panel as narrow as 24rem.
- The layout of a large window renders the expenses and a second view at once, so it also reads both.
- The wireframes of a large window no longer describe a group: this ADR does.
