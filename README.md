# InboxIQ

A private email verification tool for single checks, bulk lists, list cleaning, provider reporting, and CSV/TXT export.

## Run locally

Requires Node 22.13 or newer.

```bash
npm install
npm run build
npm start
```

Open http://127.0.0.1:3001. On first run you choose a password. Data is stored in `./data`.

For development with live reload, run `npm run dev` and open http://127.0.0.1:5173.

```bash
npm test
npm run cli -- test-smtp
npm run cli -- backup
```

## Hosting

See [DEPLOY.md](DEPLOY.md) for the Hostinger VPS setup.

## Notes

- DNS-level checks confirm that an address is well formed and its domain can receive mail. Only mailbox-level (SMTP) checks confirm an individual mailbox, and they need outbound port 25.
- Provider names come from MX records. When a domain sits behind a filtering gateway such as Proofpoint or Mimecast, the gateway is reported.
- The disposable domain list in `server/verify/disposable-data.ts` comes from [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) (CC0).
