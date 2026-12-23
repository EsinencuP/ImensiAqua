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
