# Web wireframes

Black and white wireframes of the web client: 14 screens, each at three widths. They are a **guide** for the implementation of the web client: [the functional specification](../functional.md) prevails. Where a wireframe differs from it, the specification wins; what goes beyond it is listed [at the end of this page](#beyond-the-plan).

They draw layout and content only: no color, no typography, no visual identity. The two-letter squares stand for the emoji icon of a group, and the sample data (an Italy trip with four participants, euros and one group in Swiss francs) only illustrates.

## Sources

The sources are plain HTML and one shared stylesheet, `wireframe.css`. They open in a browser straight from the disk: no build step, no network, no script. Each page adapts to the width of the window, so resizing it shows the three layouts. A panel opens from the address fragment: `expenses.html#detail`, `expenses.html#form` and `balance.html#members`.

| Page                                   | Screens                                              |
| -------------------------------------- | ---------------------------------------------------- |
| [home.html](home.html)                 | overview                                             |
| [expenses.html](expenses.html)         | expenses, expense detail (`#detail`), form (`#form`) |
| [balance.html](balance.html)           | balance, participants and invitation (`#members`)    |
| [stats.html](stats.html)               | stats                                                |
| [activity.html](activity.html)         | activity                                             |
| [settings.html](settings.html)         | group settings                                       |
| [auth.html](auth.html)                 | sign in and sign up                                  |
| [create-group.html](create-group.html) | group creation                                       |
| [join.html](join.html)                 | joining a group                                      |
| [account.html](account.html)           | account settings                                     |
| [conflict.html](conflict.html)         | synchronization conflict                             |

The sources switch layout at 1600 px and 700 px of width. These two values come from the drawings (1920, 1280 and 390 px), they are not a decision.

## Layout rules by width

|                 | Large (1920 × 1080)                                              | Normal (1280 × 800)                                                | Phone (390 × 844)                                                    |
| --------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Navigation      | sidebar: overview, groups with my balance, account               | icon rail: overview, one square per group, create or join, account | bottom bar in a group: Expenses, Balance, Stats, More                |
| Group header    | icon, title, currency and total, participants and Invite buttons | title and total, participant count and Invite buttons              | back, title (or tab name), Invite and participant count (Expenses)   |
| Tabs            | Expenses, Balance, Stats, Activity, Settings under the header    | same                                                               | Expenses, Balance, Stats in the bottom bar; More: Activity, Settings |
| Expenses        | dense table with a balances panel on the right                   | the same table with one column less (For) and a narrower panel     | two-line rows, my balance bar, floating add button                   |
| Detail and form | right panel next to the table, which stays visible               | right panel over the table and the balances panel                  | full screen, with a back or close button                             |
| Participants    | right panel opened by the header buttons                         | same                                                               | full screen under the bottom bar                                     |
| Overview        | four totals, table of all groups, recent activity on the right   | three totals, table with fewer columns, recent activity below      | two totals and one row per group; no recent activity                 |

## Screens

Each image links to its full-size version.

### 1. Overview

Source: [home.html](home.html). All the groups of the account with my balance, and the recent activity of every group (served by [#207](https://github.com/spendid-app/spendid/issues/207); the figures of each group by [#209](https://github.com/spendid-app/spendid/issues/209)).

| Large                                                                    | Normal                                                                    | Phone                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [![Overview, large](images/overview-1920.png)](images/overview-1920.png) | [![Overview, normal](images/overview-1280.png)](images/overview-1280.png) | [![Overview, phone](images/overview-390.png)](images/overview-390.png) |

### 2. Expenses

Source: [expenses.html](expenses.html). Expenses by descending date, grouped by day; search and filters; the balances and the settlement plan next to the list on a wide screen. A pending item carries a badge.

| Large                                                                    | Normal                                                                    | Phone                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [![Expenses, large](images/expenses-1920.png)](images/expenses-1920.png) | [![Expenses, normal](images/expenses-1280.png)](images/expenses-1280.png) | [![Expenses, phone](images/expenses-390.png)](images/expenses-390.png) |

### 3. Expense detail

Source: [expenses.html#detail](expenses.html#detail). All the fields, the resolved shares and the photos, with edit and delete.

| Large                                                                                      | Normal                                                                                      | Phone                                                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [![Expense detail, large](images/expense-detail-1920.png)](images/expense-detail-1920.png) | [![Expense detail, normal](images/expense-detail-1280.png)](images/expense-detail-1280.png) | [![Expense detail, phone](images/expense-detail-390.png)](images/expense-detail-390.png) |

### 4. Expense form

Source: [expenses.html#form](expenses.html#form). Expense or reimbursement, amount, date, category, payer, people concerned and split method; description and photos on the large width, behind a link elsewhere.

| Large                                                                                | Normal                                                                                | Phone                                                                              |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [![Expense form, large](images/expense-form-1920.png)](images/expense-form-1920.png) | [![Expense form, normal](images/expense-form-1280.png)](images/expense-form-1280.png) | [![Expense form, phone](images/expense-form-390.png)](images/expense-form-390.png) |

### 5. Balance

Source: [balance.html](balance.html). The balance of each participant, the settlement plan with "Mark as reimbursed", and the payment methods of the payee when I pay.

| Large                                                                 | Normal                                                                 | Phone                                                               |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [![Balance, large](images/balance-1920.png)](images/balance-1920.png) | [![Balance, normal](images/balance-1280.png)](images/balance-1280.png) | [![Balance, phone](images/balance-390.png)](images/balance-390.png) |

### 6. Stats

Source: [stats.html](stats.html). Totals, by category, by month and by participant, for all the time, a year or a month.

| Large                                                           | Normal                                                           | Phone                                                         |
| --------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------- |
| [![Stats, large](images/stats-1920.png)](images/stats-1920.png) | [![Stats, normal](images/stats-1280.png)](images/stats-1280.png) | [![Stats, phone](images/stats-390.png)](images/stats-390.png) |

### 7. Activity

Source: [activity.html](activity.html). The activity feed of the group, newest first, served by [#203](https://github.com/spendid-app/spendid/issues/203).

| Large                                                                    | Normal                                                                    | Phone                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [![Activity, large](images/activity-1920.png)](images/activity-1920.png) | [![Activity, normal](images/activity-1280.png)](images/activity-1280.png) | [![Activity, phone](images/activity-390.png)](images/activity-390.png) |

### 8. Group settings

Source: [settings.html](settings.html). Title, icon, description, currency (locked once the group has an expense), categories, exports, archive, and the actions that need a connection.

| Large                                                                                      | Normal                                                                                      | Phone                                                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [![Group settings, large](images/group-settings-1920.png)](images/group-settings-1920.png) | [![Group settings, normal](images/group-settings-1280.png)](images/group-settings-1280.png) | [![Group settings, phone](images/group-settings-390.png)](images/group-settings-390.png) |

### 9. Participants and invitation

Source: [balance.html#members](balance.html#members). Opened from the participants and Invite buttons of the header: the participants with their account state, then the link, the QR code and the owner's regeneration.

| Large                                                                                | Normal                                                                                | Phone                                                                              |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [![Participants, large](images/participants-1920.png)](images/participants-1920.png) | [![Participants, normal](images/participants-1280.png)](images/participants-1280.png) | [![Participants, phone](images/participants-390.png)](images/participants-390.png) |

### 10. Sign in and sign up

Source: [auth.html](auth.html). The only screen without navigation.

| Large                                                                 | Normal                                                                 | Phone                                                               |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [![Sign in, large](images/sign-in-1920.png)](images/sign-in-1920.png) | [![Sign in, normal](images/sign-in-1280.png)](images/sign-in-1280.png) | [![Sign in, phone](images/sign-in-390.png)](images/sign-in-390.png) |

### 11. Group creation

Source: [create-group.html](create-group.html).

| Large                                                                                  | Normal                                                                                  | Phone                                                                                |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [![Group creation, large](images/create-group-1920.png)](images/create-group-1920.png) | [![Group creation, normal](images/create-group-1280.png)](images/create-group-1280.png) | [![Group creation, phone](images/create-group-390.png)](images/create-group-390.png) |

### 12. Joining a group

Source: [join.html](join.html). Preview of the group, then "Who are you?".

| Large                                                        | Normal                                                        | Phone                                                      |
| ------------------------------------------------------------ | ------------------------------------------------------------- | ---------------------------------------------------------- |
| [![Join, large](images/join-1920.png)](images/join-1920.png) | [![Join, normal](images/join-1280.png)](images/join-1280.png) | [![Join, phone](images/join-390.png)](images/join-390.png) |

### 13. Account settings

Source: [account.html](account.html). Profile, payment methods (add, edit, delete, access log), notifications, password, export and deletion of the account.

| Large                                                                 | Normal                                                                 | Phone                                                               |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [![Account, large](images/account-1920.png)](images/account-1920.png) | [![Account, normal](images/account-1280.png)](images/account-1280.png) | [![Account, phone](images/account-390.png)](images/account-390.png) |

### 14. Synchronization conflict

Source: [conflict.html](conflict.html). My version and the server's, with the differing fields marked.

| Large                                                                    | Normal                                                                    | Phone                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [![Conflict, large](images/conflict-1920.png)](images/conflict-1920.png) | [![Conflict, normal](images/conflict-1280.png)](images/conflict-1280.png) | [![Conflict, phone](images/conflict-390.png)](images/conflict-390.png) |

## Beyond the plan

The wireframes show the following, which [the functional specification](../functional.md) does not describe. None of it is a decision: each item is to be confirmed, or dropped, when its screen is built.

### Agreed, with the server work it needs

| Wireframe                                                                            | Server work                                                                                                                                          |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recent activity across all the groups, on the overview                               | [#207](https://github.com/spendid-app/spendid/issues/207)                                                                                            |
| Per group on the overview: my balance, total spent, participants, last activity      | [#209](https://github.com/spendid-app/spendid/issues/209). The specification only lists my balance and the last activity; the other two go beyond it |
| Activity feed of a group; "added by" and "edited by" on the expense detail           | [#203](https://github.com/spendid-app/spendid/issues/203)                                                                                            |
| Editing a payment method (the specification lists it, the API only adds and deletes) | [#210](https://github.com/spendid-app/spendid/issues/210)                                                                                            |

### Not decided yet

- Stats: the "my share" and "I paid" totals, and the balance column of the table by participant (the specification gives paid and owed per participant).
- Activity: the filters by type and by participant. The "Load older" button, where the plan describes infinite scrolling; the "created the group" entry, which the specification does not list.
- Overview: the totals above the table (I am owed, I owe, one per currency, as amounts of different currencies are never added), the count of pending items, the search of groups.
- Group header: the total spent, and the initials of the participants.
- Expenses: the "My share" and "For" columns, the photo count, and the balances and settlement plan beside the list.
- Balance: one tab for what the specification splits into a Balances tab and a Settlements tab; the list of past reimbursements; the payment methods of the payee shown in the tab, masked, before any request, where the plan reads them on demand only, from the debtor of a transfer. The drawing shows them while I am owed, to give the layout.
- Account: the notification toggles by event (the data model has no preference), the management of signed-in devices (no route lists the sessions).
- The two layout switch points (1600 px and 700 px) and the content of the "More" tab on a phone.

### Not drawn

The specification prevails for everything the wireframes leave out: the empty, offline and error states (only noted on the Sign in, Join and Conflict screens), the reimbursement variant of the form, reactivating an archived participant, the preview and QR code of joining, filtering the balances, the dark theme, and the Flutter application. The phone drawings leave out some content of the large ones (recent activity, the table by participant, the filters of the feed): the specification still requires the table by participant on every width.

## Regenerating the images

The images were taken with the Playwright already used by the repository, at the three viewports with a device scale factor of 1, then reduced to 16 grey levels (the drawings have no color). From `packages/server`, for one page and one width:

```sh
bun run playwright screenshot --viewport-size="390,844" "file:///<path>/docs/dev/plan/wireframes/expenses.html#form" form-390.png
```
