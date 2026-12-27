# 0011. Older expenses are grouped by longer periods

- Status: accepted
- Date: 2026-12-27
- Issue: #560

## Context

The [plan](../plan/functional.md) groups the expenses of a group by day. A group used for a long time then becomes a
long run of headings with one or two expenses each.

Rejected:

- Periods counted back from today ("8 to 14 days ago"): they change every day, and none gives the total of a month.
- Relative names ("Last week", "Earlier in December"): a total under the name of a month that has begun would be read
  as that of the whole month.
- A heading for each day to come: recurring expenses entered ahead would bring the long run of headings back.

## Decision

The list groups the expenses by day for the last 3 days, by week for the last 2 weeks, by month for the last 12 months,
then by year. Each limit counts the current day, week or month, and is declared in `EXPENSE_PERIOD_LIMITS`
(`packages/web/src/config/expenses.ts`).

- The periods are those of the calendar. A week starts on the day of the locale.
- Where two periods overlap, the finest one keeps the days and the other one ends before it. A week over two months
  stays whole.
- A heading names a whole month or a whole year, and otherwise writes the days or the months it covers, so that its
  total is always that of its name.
- The expenses dated after today share one heading, "Upcoming".
- The table and the cards of a phone have the same groups, whichever way the date orders them. An order by another
  column has no heading.
- The search and the filters keep the groups, whose totals add up only the expenses shown.

## Consequences

An old group is shorter to go through, and its headings give what a month or a year cost. What an old day cost no longer
shows; the date stays on each expense. The same expense changes group as time passes, and the first day of a week
differs between two languages.
