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

## Browser access

Administrators create a sign-in link in Telegram (People, "Вход с компьютера"). The link works once within 3 days and becomes a 90-day session in a `__Host-` cookie; the database stores only hashes. A session acts for the administrator who created it, ends together with them, and cannot create links or change administrators. Only `/api/admin` accepts it.

To see the panel this way in development, open `/admin?user=web`.
