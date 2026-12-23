# Increment 1: an employee answers for a room

Full scope: `docs/requirements.md`.

## Done when

- Identity comes only from Telegram `initData`, verified on the server. Unknown users get their Telegram ID to pass to the administrator.
- An employee sees only assigned rooms; the server rejects any other room.
- One current answer per cycle and room. Changing 3 to 5 gives 5, and the old version stays in history.
- "No water needed" and "returns only" count as answers and differ from "no answer".
- Cancelling offers "no water needed" or "answer later".
- A concurrent edit is rejected and shows the current values.
- After the cycle's closing time the server refuses changes and the screen is read-only.
- Interface in Russian and Romanian, light and dark.

## Next increments

2. Scheduler and bot: open and close cycles, group announcement, summary, personal reminders.
3. Admin: progress, directories, schedule, manual corrections.
4. Supplier order: approval of a version, manual sending, protection against double sending.
5. Delivery and returns, history, regular orders, analytics, Excel.
