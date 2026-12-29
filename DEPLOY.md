# Deploying InboxIQ on a Hostinger VPS

InboxIQ runs in Docker behind Caddy, which obtains and renews the HTTPS certificate. Only Caddy is reachable from the internet.

## Before you start

- A Hostinger VPS running Ubuntu 22.04 or 24.04, with SSH access.
- A domain or subdomain, for example `inboxiq.example.com`.
- **Ask Hostinger support whether bulk mailbox verification is allowed on your VPS.** Hostinger [keeps port 25 open and limits VPS sending to 5 emails per minute](https://www.hostinger.com/support/7854530-is-smtp-port-25-blocked-on-hostinger-vps/). Its documentation does not say whether verification checks count toward that limit, and its terms prohibit activity that gets Hostinger IP addresses onto spam blocklists. InboxIQ starts at 5 checks per minute. DNS-level checks do not use port 25.

## 1. Install Docker

Skip this if the VPS was created from Hostinger's Docker template.

```bash
curl -fsSL https://get.docker.com | sh
docker compose version
```

## 2. Point DNS at the VPS

At your DNS provider, create an **A record** for your hostname (for example `inboxiq`) pointing to the VPS IPv4 address shown in hPanel. If you use Cloudflare, set the record to "DNS only". Check it with:

```bash
getent ahostsv4 inboxiq.example.com
```

## 3. Set the reverse DNS (PTR) record

This is needed only for mailbox checks. In hPanel, open **VPS**, select your server, and go to **Settings → IP address**. Set the PTR record for the IPv4 address to the same hostname you will use for `SMTP_HELO`. That hostname must also have an A record pointing back to the VPS.

```bash
getent hosts <VPS_IP>
```

## 4. Configure the firewall

Allow inbound TCP 22 (SSH), 80, and 443. If you use a Hostinger managed firewall in hPanel or `ufw`, make sure **outbound TCP 25** is allowed for mailbox checks.

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow out 25/tcp
ufw enable
```

## 5. Copy and configure the app

Copy the project to `/opt/inboxiq`, for example from your computer:

```bash
scp -r Dockerfile docker-compose.yml package.json package-lock.json tsconfig.json vite.config.ts .dockerignore .env.example deploy server shared web root@<VPS_IP>:/opt/inboxiq/
```

Create `/opt/inboxiq` on the VPS first with `mkdir -p /opt/inboxiq`. Then on the VPS:

```bash
cd /opt/inboxiq
cp .env.example .env
chmod 600 .env
nano .env    # set DOMAIN, SMTP_HELO, and SMTP_FROM
```

Generate the secrets and paste them into `.env`:

```bash
openssl rand -hex 32                                                   # SESSION_SECRET
docker compose build
docker compose run --rm --no-deps app node dist/server/cli.js hash-password   # PASSWORD_HASH
```

## 6. Start and test

```bash
docker compose up -d
docker compose logs -f app
docker compose exec app node dist/server/cli.js test-smtp
```

Open `https://inboxiq.example.com` and sign in. To use mailbox checks, enable them on the **Settings** page.

## 7. Backups

The database lives in the `inboxiq-data` Docker volume. Schedule a daily backup that keeps 14 days:

```bash
chmod +x deploy/backup.sh
./deploy/backup.sh
(crontab -l 2>/dev/null; echo '30 3 * * * /opt/inboxiq/deploy/backup.sh >> /var/log/inboxiq-backup.log 2>&1') | crontab -
```

Copy the `backups` folder off the VPS regularly, because it contains your email lists.

To restore a backup:

```bash
docker compose stop app
docker compose run --rm --no-deps -v "$PWD/backups:/restore:ro" --user root --entrypoint sh app \
  -c 'rm -f /data/inboxiq.db-wal /data/inboxiq.db-shm && cp /restore/inboxiq-YYYY-MM-DD.db /data/inboxiq.db && chown node:node /data/inboxiq.db'
docker compose start app
```

## Maintenance

- **Update:** copy the new files over, then run `docker compose up -d --build`. Interrupted jobs resume automatically.
- **Change the password:** generate a new hash, replace `PASSWORD_HASH` in `.env`, and run `docker compose up -d`. Existing sessions are signed out.
- **If another web server already uses ports 80 and 443:** remove the `caddy` service, publish the app on `127.0.0.1:3001:3001`, and proxy to it from that server. Forward the original `Host` header and `X-Forwarded-For`.
