# ImensiAqua

Office water orders for Imensitate as a Telegram Mini App. Requirements: `docs/requirements.md`. Current increment: `TASK.md`.

## Run locally

    npm install
    npm run dev

Set `TELEGRAM_BOT_TOKEN` in `.env.development.local` (any placeholder works locally). Without `DATABASE_URL`, development uses an embedded PostgreSQL in `.data/` with demo data. Outside Telegram, `/?user=1001`, `1002` or `1003` signs in as a demo employee and `/admin?user=1000` as the demo administrator; this exists only under `next dev`.

## Check

    npm run typecheck
    npm test
    npm run build

## Production database

`npm run db:migrate` applies new migrations to the `DATABASE_URL` in `.env.local`. Run it before deploying a version that adds files to `drizzle/`.

## Bot

After deploying, run `npm run bot:setup -- https://<site>` once. It points the bot from `.env.local` at the site and adds the menu button. Run it again after changing the token or the address.

## Notifications

The Neon Function `tick` (`functions/tick`) calls `/api/tick` every 15 minutes. That run opens and closes collections and sends what is due. Each message claims a unique key in `notifications` first, so repeated or parallel runs do not send it twice.

The function needs `TICK_URL` (`https://<site>/api/tick`) and `TICK_SECRET`. The secret is derived from the bot token: after changing the token, run `npm run bot:setup -- https://<site> --print-tick-secret` and update `TICK_SECRET` in the function.

An administrator connects the office chat by adding the bot to it, or by sending `/start@<bot>` there to move messages to another chat.

## Panel on the website

Outside Telegram the site address opens the admin panel. It belongs to the office, not to a person: changes made there have no actor in the audit log. Everyone uses one password, which an administrator sets in Telegram (People, "Панель на сайте"). A new password signs every browser out.

A sign-in becomes a 90-day session in a `__Host-` cookie. The database stores only a scrypt hash of the password and hashes of the sessions. A client address gets ten attempts in 15 minutes. When an administrator is removed or changed, the password is reset, because that person knows it. The panel cannot change its password or administrators, and only `/api/admin` accepts it.

To see the panel this way in development, open `/?user=web`.
