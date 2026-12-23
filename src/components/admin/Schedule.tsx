"use client";

import { useState } from "react";
import { getTelegram } from "@/lib/client";
import { audiences, findSlotProblem, TICK_MINUTES, type AdminState, type Audience, type Locale, type Slot } from "@/lib/contracts";
import { formatDay } from "@/lib/i18n";
import { weekdayName, type AdminMessages } from "@/lib/i18n-admin";
import type { RunCommand } from "./AdminApp";
import { Editor, Field, fieldClass, pillClass, primaryClass, selectClass } from "./ui";

type Props = { state: AdminState; locale: Locale; a: AdminMessages; run: RunCommand };
type SavedSlot = AdminState["slots"][number];

const TICK_SECONDS = TICK_MINUTES * 60;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

function SlotEditor({ slot, taken, locale, a, run, onClose }: { slot: SavedSlot | null; taken: number[]; onClose: () => void } & Omit<Props, "state">) {
  const [draft, setDraft] = useState<Slot>(() => {
    if (slot) { const { id: _, ...fields } = slot; return fields; }
    const weekday = WEEKDAYS.find((day) => !taken.includes(day)) ?? 1;
    return {
      weekday, opensAt: "09:00", closesAt: "18:00", 
      reminders: [{ audience: "primary", time: "15:00" }, { audience: "group", time: "16:30" }, { audience: "backup", time: "17:30" }],
      deliveryWeekday: (weekday % 7) + 1, deliveryTime: null, deliveryReminderAt: "09:00",
    };
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = (patch: Partial<Slot>) => { setDraft((current) => ({ ...current, ...patch })); setError(null); };
  const setReminder = (index: number, patch: Partial<Slot["reminders"][number]>) =>
    set({ reminders: draft.reminders.map((item, i) => (i === index ? { ...item, ...patch } : item)) });

  const execute = async (command: Parameters<RunCommand>[0]) => {
    setSaving(true);
    const problem = await run(command, a.duplicates.slot);
    setSaving(false);
    if (problem) setError(problem); else onClose();
  };
  const submit = () => {
    const problem = findSlotProblem(draft);
    if (problem) setError(a.problems[problem]);
    else void execute({ action: "saveSlot", id: slot?.id ?? null, slot: draft });
  };
  const dayOptions = (disabled: number[]) => WEEKDAYS.map((day) => (
    <option key={day} value={day} disabled={disabled.includes(day)}>{weekdayName(locale, day)}</option>
  ));

  return (
    <Editor
      title={a.editSlot} a={a} saving={saving} error={error} onSubmit={submit} onClose={onClose}
      extra={slot && (
        <button type="button" disabled={saving} className="min-h-11 font-semibold text-bad" onClick={() => (confirming ? void execute({ action: "deleteSlot", id: slot.id }) : setConfirming(true))}>
          {confirming ? a.confirmRemove : a.remove}
        </button>
      )}
    >
      <Field label={a.weekday}>{(id) => (
        <select id={id} className={selectClass} value={draft.weekday} onChange={(e) => {
          // Delivery keeps its distance from the collection day.
          const weekday = Number(e.target.value);
          set({ weekday, deliveryWeekday: ((draft.deliveryWeekday - draft.weekday + weekday + 6) % 7) + 1 });
        }}>{dayOptions(taken)}</select>
      )}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={a.opens}>{(id) => <input id={id} type="time" required className={fieldClass} value={draft.opensAt} onChange={(e) => set({ opensAt: e.target.value })} />}</Field>
        <Field label={a.closes}>{(id) => <input id={id} type="time" required className={fieldClass} value={draft.closesAt} onChange={(e) => set({ closesAt: e.target.value })} />}</Field>
      </div>

      <fieldset className="flex flex-col gap-2 rounded-[1.75rem] bg-mist p-3 sm:p-4">
        <legend className="float-left mb-1 font-semibold">{a.reminders}</legend>
        {draft.reminders.map((reminder, index) => (
          <div key={index} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[7.5rem_1fr_auto]">
            <input type="time" step={TICK_SECONDS} required aria-label={a.time} className={fieldClass} value={reminder.time} onChange={(e) => setReminder(index, { time: e.target.value })} />
            <select aria-label={a.audienceLabel} className={`${selectClass} order-last col-span-2 mb-2 sm:order-none sm:col-span-1 sm:mb-0`} value={reminder.audience} onChange={(e) => setReminder(index, { audience: e.target.value as Audience })}>
              {audiences.map((audience) => <option key={audience} value={audience}>{a.audience[audience]}</option>)}
            </select>
            <button type="button" aria-label={a.removeReminder} className="grid size-11 shrink-0 place-items-center rounded-full bg-control" onClick={() => set({ reminders: draft.reminders.filter((_, i) => i !== index) })}>
              <svg viewBox="0 0 20 20" className="size-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M4 4l12 12M16 4L4 16" /></svg>
            </button>
          </div>
        ))}
        {draft.reminders.length < 10 && (
          <button type="button" className={`${pillClass} self-start`} onClick={() => set({ reminders: [...draft.reminders, { audience: "backup", time: "" }] })}>{a.addReminder}</button>
        )}
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <Field label={a.deliveryDay} hint={draft.deliveryWeekday === draft.weekday ? a.deliveryNextWeek : undefined}>{(id) => (
          <select id={id} className={selectClass} value={draft.deliveryWeekday} onChange={(e) => set({ deliveryWeekday: Number(e.target.value) })}>{dayOptions([])}</select>
        )}</Field>
        <Field label={a.deliveryTime} hint={a.optional}>{(id) => (
          <input id={id} type="time" className={fieldClass} value={draft.deliveryTime ?? ""} onChange={(e) => set({ deliveryTime: e.target.value || null })} />
        )}</Field>
      </div>
      <Field label={a.deliveryReminder} hint={a.optional}>{(id) => (
        <input id={id} type="time" step={TICK_SECONDS} className={fieldClass} value={draft.deliveryReminderAt ?? ""} onChange={(e) => set({ deliveryReminderAt: e.target.value || null })} />
      )}</Field>
    </Editor>
  );
}

function Timeline({ rows }: { rows: [time: string, text: string][] }) {
  return (
    <ol className="flex flex-col gap-1.5">
      {rows.map(([time, text], index) => (
        <li key={index} className="flex gap-4"><span className="w-12 shrink-0 font-semibold tabular-nums">{time}</span><span>{text}</span></li>
      ))}
    </ol>
  );
}

function Notifications({ state, a, run }: Omit<Props, "locale">) {
  const [error, setError] = useState<string | null>(null);
  const { isRunning, botUsername, group } = state.notifications;
  const inviteUrl = botUsername && `https://t.me/${botUsername}?startgroup=connect`;
  return (
    <section className="flex flex-col gap-3 rounded-[1.75rem] bg-mist p-5">
      <h2 className="text-xl font-bold">{a.notifications}</h2>
      {!isRunning && <p className="font-semibold text-bad">{a.notRunning}</p>}
      {group ? (
        <>
          <p className="break-words">{a.group(group.title)}</p>
          <Field label={a.groupLanguage}>{(id) => (
            <select id={id} className={`${selectClass} max-w-60`} value={group.locale} onChange={async (e) => setError(await run({ action: "saveGroupLocale", locale: e.target.value as Locale }))}>
              <option value="ru">Русский</option>
              <option value="ro">Română</option>
            </select>
          )}</Field>
        </>
      ) : (
        <>
          <p>{a.noGroup}</p>
          {inviteUrl && (
            <a
              href={inviteUrl} target="_blank" rel="noreferrer" className={`${primaryClass} inline-flex items-center self-start`}
              onClick={(event) => {
                const telegram = getTelegram();
                if (telegram?.initData) { event.preventDefault(); telegram.openTelegramLink(inviteUrl); }
              }}
            >
              {a.connectGroup}
            </a>
          )}
        </>
      )}
      {error && <p role="alert" className="text-bad">{error}</p>}
      <p className="text-sm text-soft">{a.tickHint}</p>
    </section>
  );
}

/** The next two weeks, where a holiday can be skipped without touching the weekly schedule. */
function Upcoming({ state, locale, a, run }: Props) {
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="rounded-[1.75rem] bg-sky p-5">
      <h2 className="text-xl font-bold">{a.upcoming}</h2>
      {state.upcoming.length === 0 ? <p className="mt-1">{a.noNext}</p> : (
        <>
          <p className="mt-1">{a.upcomingHint}</p>
          <ul className="mt-2">
            {state.upcoming.map(({ id, orderDate, isSkipped }) => {
              const day = formatDay(locale, orderDate);
              return (
                <li key={id} className="flex items-center justify-between gap-4 border-line not-last:border-b">
                  <p className="min-w-0 py-2"><span className={isSkipped ? "line-through" : "font-semibold"}>{day}</span>{isSkipped && <span className="block text-sm">{a.skipped}</span>}</p>
                  <button
                    type="button" aria-label={`${isSkipped ? a.restore : a.skip}: ${day}`} className="min-h-12 shrink-0 font-semibold underline underline-offset-4"
                    onClick={async () => setError(await run({ action: "skipCycle", id, skip: !isSkipped }))}
                  >
                    {isSkipped ? a.restore : a.skip}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {error && <p role="alert" className="text-bad">{error}</p>}
    </section>
  );
}

export function Schedule({ state, locale, a, run }: Props) {
  const [editing, setEditing] = useState<SavedSlot | "new" | null>(null);
  const { slots } = state;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
      <Upcoming state={state} locale={locale} a={a} run={run} />

      <Notifications state={state} a={a} run={run} />
      </div>

      {slots.length === 0 && <p className="font-semibold">{a.noSlots}</p>}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {slots.map((slot) => (
          <section key={slot.id} className="flex flex-col gap-4 rounded-[1.75rem] bg-mist p-5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <h2 className="text-xl font-bold">{weekdayName(locale, slot.weekday)}</h2>
              <button type="button" className="min-h-11 rounded-full bg-control px-4 font-semibold" onClick={() => setEditing(slot)}>{a.edit}</button>
            </div>
            <Timeline rows={[
              [slot.opensAt, a.opens],
              ...slot.reminders.map(({ time, audience }): [string, string] => [time, `${a.reminder} ${a.audience[audience].toLocaleLowerCase(locale)}`]),
              [slot.closesAt, a.closes],
            ]} />
            <div>
              <h3 className="mb-1.5 font-semibold">{a.delivery}: {weekdayName(locale, slot.deliveryWeekday).toLocaleLowerCase(locale)}</h3>
              <Timeline rows={([
                [slot.deliveryReminderAt, a.deliveryReminder], [slot.deliveryTime, a.delivery],
              ] as [string | null, string][]).filter((row): row is [string, string] => row[0] !== null).sort((x, y) => x[0].localeCompare(y[0]))} />
            </div>
          </section>
        ))}
      </div>
      {slots.length < 7 && <button type="button" className={`${primaryClass} self-start`} onClick={() => setEditing("new")}>{a.addSlot}</button>}
      <p className="text-sm text-soft">{a.scheduleHint}</p>

      {editing && (
        <SlotEditor
          slot={editing === "new" ? null : editing}
          taken={slots.filter((slot) => slot !== editing).map((slot) => slot.weekday)}
          locale={locale} a={a} run={run} onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
