# 0004. The participants are a section of a group, and a phone has no bottom bar

- Status: proposed
- Date: 2026-12-22
- Issue: #238

## Context

The [plan](../plan/functional.md) shows the sections of a group as pages below the large window, picked by tabs, or by
a bottom bar on a phone, but opens the participants in a dialog there and gives them a tab of the panel on a large
window only. The same screen therefore sat in a tab at one width and behind a header button at the others, and the
invitation shared its dialog although it is listed as a screen of its own. Moving every section into panels opened from
a menu of the header was rejected: below the large window a panel covers the expenses, so it adds a click and hides the
navigation for nothing. On a phone, the bottom bar took a row of the screen for sections that are rarely opened.

## Decision

The participants are a section of a group, at `/groups/:groupId/participants`, like the balance or the settings: a tab
on a wider window and a tab of the panel on a large one. Above a phone, the participants button of the header goes
there.

The invitation is a dialog of its own, opened by the Invite button of the header (`?dialog=invite`) over whatever the
group shows. On a phone, the header holds neither button, which would repeat the section: the section offers to invite.

A phone has no bottom bar. The expenses and the balance are two tabs under the header; the other sections are in a menu
of the header, and each shows as a page of its own, without the tabs, whose Back button returns to the expenses.

## Consequences

A phone gains the height of the bar, and reaching the statistics takes one tap more. The tab bar of a wider window holds
six tabs, which is to be checked at the narrowest width that shows it.
