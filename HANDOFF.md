# Handoff

Increment 1 (employee answer flow) works locally: see `TASK.md`. Tests, typecheck and build pass.

Key facts:

- Closing time is enforced in `saveResponse` by server time, independent of any scheduler.
- `web_app` buttons work only in private chats. The group needs a `t.me/<bot>/<app>` link.
- `sendMessage` has no idempotency key, so notifications need their own unique records.
- Vercel Hobby schedules run at most every 15 minutes with a 15-minute jitter window.

Not verified: real Telegram clients, a networked PostgreSQL, truly parallel connections (tests use embedded PGlite, which has one).

Missing input: bot token, rooms and people, schedule, quantity limits (20 and 40 are placeholders).

Brand: the logo mark is a vector trace of `docs/brand/logo-original.webp`; the visual direction (sky scene, bottle filling with a wave) follows the owner's references.

Next: increment 2, scheduler and bot.
