# Handoff

Increments 1–4 are written; see `TASK.md`. Tests, typecheck and build pass.

Key facts:

- The owner enters rooms, people, days and all times in the admin panel. Never hardcode them.
- `syncCycles` opens and closes collections; `runTick` (`src/server/notify.ts`) calls it and sends messages. Both are idempotent.
- The scheduler runs every 15 minutes because a shorter interval would keep the free Neon compute awake beyond its monthly limit.
- `web_app` buttons work only in private chats. The group button is a `t.me` link.

Production: site `https://imensiaqua.vercel.app`, bot `@ImensiAqua_bot`, Neon project `imensiaqua`. Secrets are in `.env.local`; `next dev` ignores its database.

Release order: `db:migrate`, push, `bot:setup`, Neon function `tick` with a `*/15 * * * *` trigger.

Test records in production are named "Тест…"; remove them before launch.

Next: increment 5. The `empties` and `max_empties` columns are unused; drop them after this release.
