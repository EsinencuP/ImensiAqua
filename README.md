# ImensiAqua

Office water orders for Imensitate as a Telegram Mini App. Requirements: `docs/requirements.md`. Current increment: `TASK.md`.

## Run locally

    npm install
    npm run dev

Set `TELEGRAM_BOT_TOKEN` in `.env.development.local` (any placeholder works locally). Without `DATABASE_URL`, development uses an embedded PostgreSQL in `.data/` with demo data. Outside Telegram, `/?user=1001`, `1002` or `1003` signs in as a demo user; this exists only under `next dev`.

## Check

    npm run typecheck
    npm test
    npm run build
