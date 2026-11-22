# Analysis of existing projects

No open-source project examined combines offline writes, a native mobile app and rich splits: that is spendid's place. "Not stated" means the official page does not say.

## Competitors

| Product                                            | License                   | Self-hosting            | Offline                                             | Currencies                                         | Splits                                              | Account                          | Attachments              |
| -------------------------------------------------- | ------------------------- | ----------------------- | --------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------- | -------------------------------- | ------------------------ |
| [Tricount](https://tricount.com/features)          | not stated (tied to bunq) | no                      | yes, syncs when the network returns                 | conversion to one currency, rate source not stated | even by default, share editable per person          | not stated                       | receipt photos           |
| [Splitwise](https://www.splitwise.com/)            | proprietary               | no                      | yes                                                 | 100+; automatic conversion reserved to Pro         | even, uneven, %, shares                             | yes                              | receipt scanning (Pro)   |
| [Splid](https://splid.app/english)                 | not stated                | no                      | yes (offline group or sync)                         | 150+, automatic conversion                         | not stated                                          | not required                     | not stated               |
| [Split Pro](https://github.com/oss-apps/split-pro) | MIT                       | yes (Docker, Compose)   | no (PWA)                                            | conversion through a configured provider           | even, %, shares, exact, adjustments, reimbursements | yes (e-mail, Google, OIDC)       | local disk or S3         |
| [Spliit](https://github.com/spliit-app/spliit)     | MIT                       | yes (Docker, Vercel)    | no (PWA)                                            | one default currency                               | uneven                                              | no, group by link                | S3, optional             |
| [Cospend](https://github.com/julien-nc/cospend-nc) | AGPL-3.0                  | yes, as a Nextcloud app | web not stated; third-party Android and iOS clients | currencies created per project                     | custom amounts                                      | Nextcloud account or public link | links to Nextcloud files |

## What we take from them

- **Split Pro** is the best functional model: split types, activity with edits and deletions, integer amounts, deactivatable accounts, recurring expenses. Its weak point: no offline mode.
- **Spliit** shows the minimum viable product (group by link, "who are you?"); spendid keeps that idea for participants, but with accounts.
- **Cospend** proves that participants can be kept independent of accounts and that a settlement plan can be produced, but it depends on Nextcloud.
- **Tricount**: the offer is free, with no ads and no expense cap. Multiple payers per expense and export formats are not confirmed by the official pages: spendid keeps multiple payers, CSV and JSON in any case.
