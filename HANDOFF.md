# Handoff

Increments 1 and 2 work locally: see `TASK.md`.

Key facts:

- The owner enters rooms, people, days and all times in the admin panel. Never hardcode them.
- `syncCycles` (`src/server/schedule.ts`) opens and closes collections. It runs on each page load and is idempotent; the background job must call it too.
- Each cycle stores its own `reminders` and delivery fields. Nothing sends them yet.
- `web_app` buttons work only in private chats; the group needs a `t.me/<bot>/<app>` link. `sendMessage` has no idempotency key.
- Vercel Hobby schedules run at most every 15 minutes with a 15-minute jitter window.

Not verified: real Telegram clients.

Launch: repository `EsinencuP/ImensiAqua`, bot `@ImensiAqua_bot` (token in `.env.local`), Neon project `imensiaqua` (Frankfurt) is migrated; `next dev` ignores it.

Increment 3 started: `/api/telegram` answers /start; after each token or address change run `npm run bot:setup`. Site: `https://imensiaqua.vercel.app`.

Next: scheduled group announcement and reminders.
