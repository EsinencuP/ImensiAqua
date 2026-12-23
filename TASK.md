# Increment 2: administrator settings

Full scope: `docs/requirements.md`. Increment 1 (an employee answers for a room) is complete.

## Done when

- The administrator sets everything in the app: collection days, opening and closing times, reminders (time and audience), delivery day and time, returns reminder, rooms, people, responsible people, limits.
- Collections open and close by this schedule in Chisinau time, once each, also after a restart.
- Edits apply to the running and future collections; closed ones do not change. A closed one can be reopened today if the schedule now ends later.
- A new room can answer in the running collection.
- Only administrators get in; nobody can remove their own access. Every change is logged with old and new values.
- The first administrator comes from `INITIAL_ADMIN_TELEGRAM_ID`.

## Next increments

3. Bot and background job: group announcement, summary, reminders at the configured times.
4. Admin: collection progress, manual corrections, one-off date changes and holidays.
5. Supplier order: approval of a version, manual sending, protection against double sending.
6. Delivery and returns, history, regular orders, analytics, Excel.
