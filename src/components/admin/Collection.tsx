"use client";

import { useState } from "react";
import type { AdminState, CollectionRoom, Locale } from "@/lib/contracts";
import { formatDay, formatMoment, messages } from "@/lib/i18n";
import type { AdminMessages } from "@/lib/i18n-admin";
import { officeDate } from "@/lib/office-time";
import type { RunCommand, Tab } from "./AdminApp";
import { Editor, Field, fieldClass, listClass, pillClass, primaryClass, rowClass } from "./ui";

type Props = { state: AdminState; locale: Locale; a: AdminMessages; run: RunCommand };
type Current = NonNullable<AdminState["current"]>;

/** Everything that would keep the process from running by itself, with a way to fix it. */
function Attention({ state, a, onTab }: Pick<Props, "state" | "a"> & { onTab: (tab: Tab) => void }) {
  const { rooms, people, notifications } = state;
  const active = rooms.filter((room) => room.isActive);
  const canAnswer = (id: string | null) => people.some((person) => person.id === id && person.isActive);
  const noPrimary = active.filter((room) => !canAnswer(room.primaryId)).map((room) => room.number);
  const responsible = new Set(active.flatMap((room) => [room.primaryId, ...room.backupIds]));
  const notStarted = people.filter((p) => p.isActive && !p.botConnected && responsible.has(p.id)).map((p) => p.displayName);
  const items: [Tab, string][] = [];
  if (!notifications.isRunning) items.push(["schedule", a.notRunning]);
  if (!notifications.group) items.push(["schedule", a.attention.noGroup]);
  if (state.slots.length === 0) items.push(["schedule", a.noSlots]);
  if (state.newcomers.length) items.push(["people", a.attention.newcomers(state.newcomers.length)]);
  if (active.length === 0) items.push(["rooms", a.noRooms]);
  if (noPrimary.length) items.push(["rooms", a.attention.noPrimary(noPrimary.join(", "))]);
  if (notStarted.length) items.push(["people", a.attention.notStarted(notStarted.join(", "))]);
  if (items.length === 0) return null;
  return (
    <section className="rounded-[1.75rem] border border-line px-5 pt-4 pb-2">
      <h2 className="text-xl font-bold">{a.attention.title}</h2>
      <ul>
        {items.map(([tab, text]) => (
          <li key={text} className="border-line not-last:border-b">
            <button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 py-2.5 text-left" onClick={() => onTab(tab)}>
              <span className="min-w-0 break-words">{text}</span>
              <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 4l6 6-6 6" /></svg>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AnswerEditor({ room, isOpen, hasGroup, a, run, onClose }: Pick<Props, "a" | "run"> & { room: CollectionRoom; isOpen: boolean; hasGroup: boolean; onClose: () => void }) {
  const isAnswered = room.response.state === "submitted";
  const [water, setWater] = useState(isAnswered ? String(room.response.water) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (isAnswered && Number(water) === room.response.water) return onClose();
    setSaving(true);
    const problem = await run({ action: "answerForRoom", roomId: room.id, water: Number(water), expectedVersion: room.response.version });
    setSaving(false);
    if (problem) setError(problem); else onClose();
  };
  return (
    <Editor title={`${a.editRoom} ${room.number}`} a={a} saving={saving} error={error} onSubmit={() => void submit()} onClose={onClose}>
      <Field label={a.answerWater} hint={a.answerHint}>{(id) => (
        <input id={id} type="number" inputMode="numeric" min={0} max={1000} required className={fieldClass} value={water} onChange={(e) => { setWater(e.target.value); setError(null); }} />
      )}</Field>
      {!isOpen && hasGroup && <p className="text-sm text-soft">{a.correctionHint}</p>}
    </Editor>
  );
}

function Delivery({ current, state, locale, a, run }: Props & { current: Current }) {
  const [error, setError] = useState<string | null>(null);
  if (!current.deliveryDate) return null;
  const isAhead = current.deliveryDate >= officeDate(new Date(state.serverNow));
  const { isDeliveryCancelled: isCancelled } = current;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <p className={isCancelled ? "text-soft line-through" : ""}>{messages[locale].delivery(formatDay(locale, current.deliveryDate), current.deliveryTime)}</p>
      {isCancelled && <p className="font-semibold">{a.deliveryCancelled}</p>}
      {isAhead && (
        <button type="button" className="min-h-11 font-semibold underline underline-offset-4" onClick={async () => setError(await run({ action: "setDelivery", id: current.id, cancelled: !isCancelled }))}>
          {isCancelled ? a.restoreDelivery : a.cancelDelivery}
        </button>
      )}
      {error && <p role="alert" className="text-bad">{error}</p>}
    </div>
  );
}

function Answers({ current, state, locale, a, run }: Props & { current: Current }) {
  const [editing, setEditing] = useState<CollectionRoom | null>(null);
  const t = messages[locale];
  const people = (roomId: string) => {
    const room = state.rooms.find(({ id }) => id === roomId);
    return [room?.primaryId, ...(room?.backupIds ?? [])].flatMap((id) => state.people.find((p) => p.id === id)?.displayName ?? []).join(", ");
  };
  // Rooms that still need attention come first; the order inside each group stays by number.
  const rank = ({ response }: CollectionRoom) => (response.state === "none" ? 0 : response.water > 0 ? 1 : 2);
  const rooms = [...current.rooms].sort((x, y) => rank(x) - rank(y));
  return (
    <>
      <ul className={listClass}>
        {rooms.map((room) => {
          const isAnswered = room.response.state === "submitted";
          const detail = isAnswered ? room.answeredBy ?? a.panel : people(room.id);
          return (
            <li key={room.id} className={rowClass}>
              <div className="min-w-0">
                <p className="text-lg font-bold break-words">{room.number}</p>
                <p className={isAnswered ? "" : "font-semibold text-bad"}>{!isAnswered ? a.noAnswer : room.response.water > 0 ? t.water(room.response.water) : t.noWater}</p>
                {detail && <p className="text-sm break-words text-soft">{detail}</p>}
              </div>
              <button type="button" className={`${pillClass} shrink-0`} aria-label={`${isAnswered ? a.edit : a.setAnswer}: ${room.number}`} onClick={() => setEditing(room)}>
                {isAnswered ? a.edit : a.setAnswer}
              </button>
            </li>
          );
        })}
      </ul>
      {editing && <AnswerEditor room={editing} isOpen={current.isOpen} hasGroup={state.notifications.group !== null} a={a} run={run} onClose={() => setEditing(null)} />}
    </>
  );
}

export function Collection({ onTab, ...props }: Props & { onTab: (tab: Tab) => void }) {
  const { state, locale, a, run } = props;
  const [error, setError] = useState<string | null>(null);
  const now = new Date(state.serverNow);
  const { current, next } = state;
  const answered = current?.rooms.filter(({ response }) => response.state === "submitted") ?? [];
  const total = answered.reduce((sum, { response }) => sum + response.water, 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="rounded-[1.75rem] bg-sky p-5">
          {current && (
            <>
              <h2 className="font-semibold">{current.isOpen ? a.openUntil(formatMoment(locale, current.closesAt, now)) : a.lastCollection(formatDay(locale, current.orderDate ?? officeDate(new Date(current.opensAt))))}</h2>
              <p className="mt-1 text-4xl font-bold">{messages[locale].water(total)}</p>
              <p className="mt-1">{a.answered(answered.length, current.rooms.length)}</p>
              <Delivery {...props} current={current} />
            </>
          )}
          {!current?.isOpen && (
            <p className={current ? "mt-2" : "text-xl font-bold"}>{next ? a.next(formatMoment(locale, next.opensAt, now)) : a.noNext}</p>
          )}
          {current?.canReopen && (
            <button type="button" className={`${primaryClass} mt-3`} onClick={async () => setError(await run({ action: "reopenCycle" }))}>{a.reopen}</button>
          )}
          {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
        </section>
        <Attention state={state} a={a} onTab={onTab} />
      </div>
      {current && current.rooms.length > 0 && <Answers {...props} current={current} />}
    </div>
  );
}
