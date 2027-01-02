# Analysis of existing projects

No open-source project examined combines offline writes, live updates, a native mobile app and rich splits: that is spendid's place. "Not stated" means the official page does not say.

Checked on 2027-01-02: the projects whose source is public by reading their code, without running it, and the others on their official pages and store listings. None was installed.

## Competitors

| Product                                            | License                                  | Self-hosting            | Currencies                                         | Splits                                              | Account                          | Attachments              |
| -------------------------------------------------- | ---------------------------------------- | ----------------------- | -------------------------------------------------- | --------------------------------------------------- | -------------------------------- | ------------------------ |
| [Tricount](https://tricount.com/features)          | not stated (tied to bunq)                | no                      | conversion to one currency, rate source not stated | even by default, share editable per person          | not stated                       | receipt photos           |
| [Splitwise](https://www.splitwise.com/)            | proprietary                              | no                      | 100+; automatic conversion reserved to Pro         | even, uneven, %, shares                             | yes                              | receipt scanning (Pro)   |
| [Splid](https://splid.app/english)                 | not stated                               | no                      | 150+, automatic conversion                         | not stated                                          | not required                     | not stated               |
| [Split Pro](https://github.com/oss-apps/split-pro) | MIT                                      | yes (Docker, Compose)   | conversion through a configured provider           | even, %, shares, exact, adjustments, reimbursements | yes (e-mail, Google, OIDC)       | local disk or S3         |
| [Spliit](https://github.com/spliit-app/spliit)     | MIT                                      | yes (Docker, Vercel)    | one default currency                               | uneven                                              | no, group by link                | S3, optional             |
| [Cospend](https://github.com/julien-nc/cospend-nc) | AGPL-3.0                                 | yes, as a Nextcloud app | currencies created per project                     | custom amounts                                      | Nextcloud account or public link | links to Nextcloud files |
| [Splex](https://github.com/steve192/splex)         | source visible, commercial use forbidden | yes (Docker)            | several, converted when entered                    | equal, exact, %, adjusted equal; multiple payers    | yes (e-mail link, Google)        | images and PDF           |

## Offline use and live updates

| Client                                                                                   | Read offline                                                 | Add offline            | Edit or delete offline | Changes of the others                             |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------- | ---------------------- | ------------------------------------------------- |
| Tricount                                                                                 | not stated                                                   | yes                    | not stated             | not stated                                        |
| Splitwise                                                                                | not stated                                                   | yes                    | not stated             | not stated; push notifications                    |
| [Settle Up](https://settleup.io/)                                                        | not stated                                                   | yes                    | not stated             | a notification when someone adds an expense       |
| Splid                                                                                    | not stated                                                   | yes                    | not stated             | not stated                                        |
| Split Pro (web)                                                                          | partly: the service worker keeps 16 API answers for 24 hours | no                     | no                     | on coming back to the page; push notifications    |
| Spliit (web)                                                                             | no                                                           | no                     | no                     | on coming back to the page                        |
| [Spliit for iOS](https://github.com/spliit-app/spliit-ios) (official)                    | no                                                           | no                     | no                     | pull to refresh                                   |
| [Spliit2Go](https://github.com/sharneng/spliit2go) (Android and iOS, unofficial)         | yes                                                          | yes                    | no                     | on opening and pull to refresh                    |
| Splex (web and Android)                                                                  | not checked                                                  | yes, new expenses only | no                     | no live channel                                   |
| Cospend (web)                                                                            | no                                                           | no                     | no                     | on reload                                         |
| [IHateMoney](https://github.com/spiral-project/ihatemoney) (web)                         | no                                                           | no                     | no                     | on reload                                         |
| [Cowspent](https://github.com/helcel-net/cowspent) (Android, for Cospend and IHateMoney) | yes                                                          | yes                    | yes                    | on opening, at most once a minute, and on request |

Both web clients without offline writes have the request for it: an [open pull request on Spliit](https://github.com/spliit-app/spliit/pull/689) and an [open issue on Split Pro](https://github.com/oss-apps/split-pro/issues/105).

## What we take from them

- **Split Pro** is the best functional model: split types, activity with edits and deletions, integer amounts, deactivatable accounts, recurring expenses. Its weak point: no offline writes.
- **Spliit** shows the minimum viable product (group by link, "who are you?"); spendid keeps that idea for participants, but with accounts.
- **Cospend** proves that participants can be kept independent of accounts and that a settlement plan can be produced, but it depends on Nextcloud.
- **Splex** is the closest: multiple payers, rich splits, an Android app and expenses added offline, under a license that forbids commercial use.
- **Tricount**: the offer is free, with no ads and no expense cap. Multiple payers per expense and export formats are not confirmed by the official pages: spendid keeps multiple payers, CSV and JSON in any case.
- **Offline**: the proprietary applications all announce adding expenses offline, and say nothing of editing them. Spliit2Go only adds, which spares it conflicts; spendid also edits and deletes offline, so it has to handle them.
- **Live updates** are where spendid can stand apart: no client read receives the changes of the others as they happen, and none of the official pages announces it. A proprietary application may do it without saying so.
