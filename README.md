<div align="center">

<img src="packages/web/public/favicon.svg" alt="" width="88">

# spendid

</div>

> [!CAUTION]
> spendid is in beta. Do not expose it to the internet without protection. With real data, automatic backups are recommended.

<div align="center">

**Share expenses with your groups: who paid what, who owes whom, and how to settle up.**

A free, open-source and self-hostable alternative to Tricount.

[**Install**](https://docs.spendid.maelchiotti.dev/self-hosting/quick-start) ·
[Documentation](https://docs.spendid.maelchiotti.dev) ·
[Documentation en français](https://docs.spendid.maelchiotti.dev/fr/) ·
[Releases](https://github.com/spendid-app/spendid/releases) ·
[Contributing](CONTRIBUTING.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/group-dark.webp">
  <img src="docs/images/readme/group-light.webp" alt="A group on a wide screen: its expenses, the balance of each participant and the reimbursements to make.">
</picture>

## What it does

- **Create a group** for a trip, a flat or an event, in the currency of your choice.
- **Invite the others** with a link or a QR code. You can also add people who have no account: they count in the expenses like everyone else.
- **Add expenses** with one or several payers, split evenly, by shares, by amounts or by percentages.
- **Read the balances** to see who owes whom, and mark each payment as reimbursed.
- **Find an expense** by text, category, participant or period.
- **Keep going offline** in an open group. Your changes stay on the device and are sent when the network returns.
- **Host it yourself** to keep your data on your server, with no advertising, no tracking and no mandatory third-party service.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/phone-expenses-dark.webp">
    <img src="docs/images/readme/phone-expenses-light.webp" width="32%" alt="The expenses of a group on a phone, by day.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/phone-form-dark.webp">
    <img src="docs/images/readme/phone-form-light.webp" width="32%" alt="The form of an expense on a phone, split by shares.">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/phone-balance-dark.webp">
    <img src="docs/images/readme/phone-balance-light.webp" width="32%" alt="The balances of a group on a phone, and who pays whom.">
  </picture>
</p>

**Not there yet**: the app is in English, and its French translation is in progress. It needs a network to open, and there is no mobile app. Receipt photos, exports, statistics, the activity feed and notifications are on the [roadmap](docs/dev/plan/roadmap.md).

## Install

**Version 0.1.0 is not published yet**, so its image cannot be downloaded: until then, [build the image](https://docs.spendid.maelchiotti.dev/development/build-image) and start it from the sources.

One container serves the web app and its API, for amd64 and arm64, with its data in SQLite or PostgreSQL. The image is `ghcr.io/spendid-app/spendid:0.1.0`.

The [quick start](https://docs.spendid.maelchiotti.dev/self-hosting/quick-start) gets a server running with Docker Compose in five steps. Then see how to [open it to others](https://docs.spendid.maelchiotti.dev/self-hosting/network-access) and [back it up](https://docs.spendid.maelchiotti.dev/self-hosting/backup).

## Develop

[Run the project](https://docs.spendid.maelchiotti.dev/development/) explains how to install, check and test it, and [Architecture](https://docs.spendid.maelchiotti.dev/development/architecture) what each package holds. The decisions are in the [design plan](docs/dev/plan/README.md) and the [decision records](docs/dev/decisions).

## Contribute

Every change starts from a [GitHub issue](https://github.com/spendid-app/spendid/issues). Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md) first. To report a vulnerability, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## License

spendid is free software, under the [GNU Affero General Public License](LICENSE), version 3 or any later version (`AGPL-3.0-or-later`).
