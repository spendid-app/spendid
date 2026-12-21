# Guide

This section will explain how to use spendid: create a group, add expenses, read the balances and settle up. It is written as the features are built.

## Create a group

Choose **Create or join** in the sidebar, or **Create a group** on the overview, then fill in the form:

- **Title**: up to 80 characters.
- **Icon**: optional. The button beside the title opens the icons by category, with a search.
- **Currency**: every amount of the group is in this currency. It can be changed until the group has its first expense.
- **Description**: up to 1024 characters, optional.
- **Participants**: you are the first one, under the name of your account. Add the others by name; you can then change your own name, or choose **This is me** on another participant; two participants cannot have the same name, whatever the case.

**Create** opens it. If the connection fails, send the form again: it creates the group only once.

## Browse the expenses

A group opens on its expenses, the most recent day first. Each one shows its title, its amount, who paid it and its date; as the width allows, the list also shows who it was paid for, its category and how it is split. Your own participant stands out in bold, here and everywhere else in the group. The heading of each day gives what was spent that day, reimbursements excluded, and stays at the top while its expenses scroll, until the next day pushes it away. Rest the pointer on a cell to read what it cuts, or what the row leaves out: what each participant owes, what each payer paid, the description of the expense.

On a wide screen, the end of a row offers to edit, duplicate or delete the expense: a button for each when the list is wide enough, and a **⋯** menu otherwise. A right click on a row opens the same menu.

Choose an expense to open, in a window over the list, its description, what each participant paid and owes, who added it and who last edited it. **Edit** and **Duplicate** open the form below. **Delete** asks for a confirmation, then removes the expense for every member: it cannot be undone.

## Add or edit an expense

**Add an expense**, in the header of the group, opens the form in a window over the page, and the arrow beside it offers **Add a reimbursement**. On a phone, the floating **+** button offers both; **Edit** and **Duplicate** open it filled with an expense, a duplicate dated today.

- A reimbursement goes from one participant (**From**) to another (**To**), without category or split.
- **Title**, **Amount** and **Date**: the amount is typed as your language writes it (`42.10` in English, `42,10` in French), with no more decimals than the currency has. The date is today's by default.
- **Category** and **Description**: optional.
- **Paid by**: you by default. **Several**, beside the label, lets you tick who paid and give each one their amount, which must add up to the total.
- **Paid for**: tick the participants concerned, then choose how to split, beside the label: **Even**, **Shares** (a whole number for each, such as 2 for a couple), **Amounts** (which add up to the total) or **Percentages** (which add up to 100%). The share of each participant shows as you type, worked out as the server will, and so does what is left to split or by how much the amounts go over.

Archived participants are not offered for a new expense; an expense you edit keeps those it already names.

**Create**, or **Edit** for an expense you edit, puts the expense in the list at once, even offline: it is sent with the next synchronization. Closing the window or the page before that, or **Cancel**, gives up what you typed.

## Read the balances and settle up

The **Balance** tab gives the balance of each participant: what they paid minus what they owe. A positive balance is owed to them, a negative one they owe. Below it, or beside it when the screen is wide enough, **Reimbursements** says who pays whom and how much to bring every balance to zero; **All** and **Mine**, beside the title, show every reimbursement or only those you pay or receive. On a large window, the balance shows in the panel beside the expenses.

**Mark as reimbursed**, on a reimbursement, opens the form of a new reimbursement filled with its participants and its amount: lower the amount for a partial payment, and the rest stays in the list.

If another member records a reimbursement between the same two participants at the same time, yours is held back and the group shows theirs: **Add mine** records yours as well, **Drop mine** gives it up.

## Manage the participants

**Participants**, in the header of the group, opens the list of its participants: in a panel over the page, or as a tab of the panel beside the expenses on a large window. Under each name, the list says whether the participant is linked to an account, and which account owns the group; your own participant is marked **(me)**.

- **Add**, below the list, creates a participant. Two active participants cannot have the same name, whatever the case.
- The pencil beside a name renames the participant, in every expense that names it.
- The **⋯** menu of a participant without an account offers **Archive**: the participant is no longer offered for new expenses, but keeps its expenses and its balance. An archived participant can be reactivated; if an active participant has taken its name in the meantime, give it another one.
- **Delete**, in the same menu, removes a participant for good, once confirmed. It is refused for a participant that an expense names: archive it instead.

A participant linked to an account is neither archived nor deleted. The owner of the group can **Remove the account** from its menu: the account leaves the group and loses access to it, and its participant stays, with no account. This needs a connection; the other changes are made offline too, and sent with the next synchronization.

## Invite to the group

Below the participants, every member finds the invitation link of the group and its QR code: **Copy the link**, or **Share** it where the device offers to share. Whoever opens it joins the group and chooses who they are among the participants without an account.

The owner can **Regenerate the link**, online: the previous link and its QR code stop working.
