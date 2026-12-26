# Guide

This section will explain how to use spendid: create a group, add expenses, read the balances and settle up. It is written as the features are built.

## Create a group

Choose **Create a group** in the sidebar or on the overview, then fill in the form:

- **Title**: up to 80 characters.
- **Icon**: optional. The button beside the title opens the icons by category, with a search.
- **Currency**: every amount of the group is in this currency. It can be changed until the group has its first expense.
- **Description**: up to 1024 characters, optional.
- **Participants**: you are the first one, under the name of your account. Add the others by name; you can then change your own name, or choose **This is me** on another participant. If you keep the accounts without sharing the expenses, press **Me** to be none of the participants: yours can then be removed. Two participants cannot have the same name, whatever the case.

**Create** opens it. If the connection fails, send the form again as it is: it creates the group only once. If you change something or close the form first, check the list of your groups: the first one may already be there, and creating it again would make a second one.

## Browse the expenses

A group opens on its expenses, the most recent day first. Each one shows its title, its amount, who paid it and its date; as the width allows, the list also shows who it was paid for, its category and how it is split. Your own participant stands out in bold, here and everywhere else in the group. The heading of each day gives what was spent that day, reimbursements excluded, and stays at the top while its expenses scroll, until the next day pushes it away. Rest the pointer on a cell to read what it cuts, or what the row leaves out: what each participant owes, what each payer paid, the description of the expense.

On a wide screen, the end of a row offers to edit, duplicate or delete the expense: a button for each when the list is wide enough, and a **⋯** menu otherwise. A right click or a long press on a row, or on a card of a phone, opens the same menu.

Choose an expense to open, in a window over the list, its description, what each participant paid and owes, who added it and who last edited it. **Edit** and **Duplicate** open the form below. **Delete** asks for a confirmation, then removes the expense for every member: it cannot be undone.

## Add or edit an expense

**Add an expense**, in the header of the group, opens the form in a window over the page, and the arrow beside it offers **Add a reimbursement**. On a phone, the floating **+** button offers both; **Edit** and **Duplicate** open it filled with an expense, a duplicate dated today.

- A reimbursement goes from one participant (**From**) to another (**To**), without category or split.
- **Title**, **Amount** and **Date**: the amount is typed as your language writes it (`42.10` in English, `42,10` in French), with no more decimals than the currency has. In English, a comma works too (`42,10`), but `1,234` is one thousand two hundred thirty-four. The date is today's by default.
- **Category** and **Description**: optional.
- **Paid by**: you by default; if you are none of the participants, choose who paid. **Several**, beside the label, lets you tick who paid and give each one their amount, which must add up to the total.
- **Paid for**: tick the participants concerned, then choose how to split, beside the label: **Even**, **Shares** (a whole number for each, such as 2 for a couple), **Amounts** (which add up to the total) or **Percentages** (which add up to 100%). The share of each participant shows as you type, worked out as the server will, and so does what is left to split or by how much the amounts go over.

Archived participants are not offered for a new expense; an expense you edit keeps those it already names.

**Create**, or **Save** for an expense you edit, puts the expense in the list at once, even offline. As long as the server cannot be reached, a message says that the expense is saved on this device; it is sent when the network comes back, when you return to the window or the next time you open spendid, whatever page is open. If someone else changed the expense in the meantime, or the group is no longer available, a message says that your change was not applied. Closing the window or the page before that, or **Cancel**, gives up what you typed.

## Read the balances and settle up

The **Balance** tab gives the balance of each participant: what they paid minus what they owe. A positive balance is owed to them, a negative one they owe. Below it, or beside it when the screen is wide enough, **Reimbursements** says who pays whom and how much to bring every balance to zero; **All** and **Mine**, beside the title, show every reimbursement or only those you pay or receive, if you are one of the participants. On a large window, the balance shows in the panel beside the expenses.

**Mark as reimbursed**, on a reimbursement, opens the form of a new reimbursement filled with its participants and its amount: lower the amount for a partial payment, and the rest stays in the list.

If another member records a reimbursement between the same two participants at the same time, yours is held back and the group shows theirs: **Add mine** records yours as well, **Drop mine** gives it up.

## Manage the participants

**Participants**, a section of the group beside the balance, lists its participants; on a phone it is in the **⋯** menu of the header. Above a phone, the participants button in the header of the group opens it too. A participant linked to an account shows the photo of that account, or colored initials without one, and the name of the account under its own. Both are read again each time the list opens; without a connection, the list shows the last ones read, or the initials of the participant. A badge marks the one whose account owns the group, and the archived participants, listed last. Your own participant is marked **(me)**.

- **Add participant**, below the list (**Add** where space is short), creates one. Two active participants cannot have the same name, whatever the case.
- The pencil beside a name turns it into a field: press Enter to rename the participant in every expense that names it, or Escape to cancel.
- A participant without an account offers **Archive**, as a button of its row or, where space is short, in its **⋯** menu: the participant is no longer offered for new expenses, but keeps its expenses and its balance. An archived participant can be reactivated; if an active participant has taken its name in the meantime, give it another one.
- **Delete**, beside it, removes a participant for good, once confirmed. It is refused for a participant that an expense names: archive it instead.

A participant linked to an account is neither archived nor deleted. The owner of the group can **Unlink the account**: the member keeps their access, without being one of the participants. **Remove the account** takes their access away: the account leaves the group and loses access to it, and its participant stays, with no account. The changes that need a connection are this one and the two below; the others are made offline too, and sent with the next synchronization.

You do not have to be one of the participants. **This is not me**, on your own participant, leaves it in the group with its expenses and no account; you stay a member, with the same rights. **This is me**, on an active participant without an account, makes it yours. **Other members**, below the participants, lists the members who are none of them, under the names of their accounts. In the overview, a dash stands for your balance in a group where you are no participant, and the group counts in no total.

## Change the settings of a group

**Settings**, a section of the group beside the balance, is in the **⋯** menu of the header on a phone. Every member can change what follows, offline too:

- **General**: the title, the icon, the currency and the description; **Save** applies them for every member. The currency is locked once the group has an expense. It stays so when every expense was deleted: the server then refuses the change, and the group keeps its currency.
- **Categories**: each one shows how many expenses it has. The field below the list adds one, with its icon. The pencil beside a category changes its name and its icon; the bin deletes it, once confirmed, and its expenses stay without a category: the confirmation says how many. Two categories cannot have the same name, whatever the case, and a group holds at most 1000 of them.

**Actions** holds what needs a connection; offline, its buttons cannot be used:

- **Archive** moves the group to the archived groups of your overview, for you only; **Restore** brings it back.
- **Transfer** makes another member the owner of the group; you stay a member. Only the owner can do it.
- **Leave** takes away your access to the group: your participant, if you have one, stays, with no account. The changes you made offline are sent first. The owner transfers the ownership before leaving, unless they are the last member.
- **Delete** removes the group for every member, for good. Only the owner can do it, by typing the title of the group.

## Invite to the group

**Invite**, in the header of the group, or on a phone below the list of participants, shows every member its invitation link and QR code. Each can be copied, or shared where the device offers to share. Whoever opens the link can [join the group](#join-a-group).

The owner can **Regenerate the link**, online: the previous link and its QR code stop working.

## Manage your account

**Settings**, in the menu of your account, holds what belongs to you rather than to a group, in four tabs. Its changes need a connection, except the theme, which stays on this device.

- **Profile**: your photo, a JPEG, PNG or WebP image of at most 5 MiB, which the members of your groups may see; without one, your initials stand for you. Press your initials to add a photo, or one of the two round buttons on a photo to change or remove it. A photo you choose can be moved, enlarged and rotated before **Apply**. **Display name** names your account; your participants keep the name they have in each group. **Save** applies the photo and the name; **Cancel** puts back the saved ones.
- **Preferences**: the language and the theme. The theme is that of this device; the language is also the one of the e-mails that the server sends you. The menu of your account changes both on this device only; **Preferences** then says that your account uses another language, and offers to use that of the device.
- **Account**: your password and the deletion of your account. **Change**, beside **Password**, asks for the current password, then twice for the new one. Every other device is signed out.
- **About**: the address and the version of the server, what it offers (sign-up, e-mails, push notifications) and its limits, the license, the source code and the documentation.

**Delete**, beside **Delete my account**, asks for a confirmation, then signs out every device. The account is deleted 30 days later: signing in before then cancels the deletion, and nothing else does. Your participants and your expenses stay in their groups, with no account. If you owned a group, its oldest other member becomes the owner.

**Sign out**, in the menu of your account, removes the copy of your groups from this device. If the server has not received all of your changes, a confirmation says how many would be lost: choose **Cancel** and reconnect to the server to send them.

## Join a group

Open the invitation link, or scan its QR code. Already in the application, for instance in the installed app, which has no address bar, choose **Join a group** in the sidebar or on the overview, then paste the link: **Continue** opens the same page as the link. A text that is not an invitation link of your server is refused, with the reason; the link of another server opens in a browser. Without a session, sign in or sign up first: the invitation opens right after. On a server that registers by invitation, the link takes the place of the invitation code. If the server asks you to confirm your e-mail address, do it, then sign in from the page you signed up on, or open the link again.

Then say who you are: one of the participants without an account, **Someone else** to add a participant under your name, or **No one** to manage the group without sharing its expenses. **Join** opens the group. If another person took the same participant in the meantime, choose again. A member who opens the link goes straight to the group.

A link that no longer works was replaced by the owner of the group: ask a member for the current one.
