"use client";

import { useState } from "react";
import type { AdminState, Locale, Newcomer, Person, Placement } from "@/lib/contracts";
import type { AdminMessages } from "@/lib/i18n-admin";
import type { RunCommand } from "./AdminApp";
import { PanelAccess } from "./PanelAccess";
import { Check, Editor, Field, fieldClass, listClass, pillClass, primaryClass, rowClass, selectClass } from "./ui";

type Props = { state: AdminState; a: AdminMessages; run: RunCommand };
type SavedPerson = AdminState["people"][number];

type EditorProps = Props & { person: SavedPerson | null; newcomer: Newcomer | null; onClose: () => void };

function PersonEditor({ person, newcomer, state, a, run, onClose }: EditorProps) {
  const initial = person ?? newcomer;
  const [draft, setDraft] = useState<Omit<Person, "telegramId">>(() => ({
    displayName: initial?.displayName ?? "", role: person?.role ?? "employee",
    locale: initial?.locale ?? "ru", isActive: person?.isActive ?? true,
  }));
  const [telegramId, setTelegramId] = useState(initial ? String(initial.telegramId) : "");
  const [roomNumber, setRoomNumber] = useState("");
  const [chosenKind, setKind] = useState<Placement["kind"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // People who already have rooms are moved on the rooms screen, where the whole room is visible.
  const canPlace = !state.rooms.some((r) => r.primaryId === person?.id || (person && r.backupIds.includes(person.id)));
  const number = roomNumber.trim();
  const room = state.rooms.find((r) => r.number.toLocaleLowerCase() === number.toLocaleLowerCase());
  const primary = state.people.find((p) => p.id === room?.primaryId);
  // The first person of a room is its main one, the next one is a backup.
  const kind = chosenKind ?? (primary ? "backup" : "primary");
  const roomHint = !number ? a.optional : !room ? a.roomWillBeCreated : primary ? (kind === "primary" ? a.replacesPrimary : a.currentPrimary)(primary.displayName) : undefined;
  const isMe = person?.id === state.me.id;
  const isBrowser = state.panel === null;
  // The server enforces the same rules.
  const isLocked = isMe || (isBrowser && person?.role === "admin");
  const set = (patch: Partial<typeof draft>) => { setDraft((current) => ({ ...current, ...patch })); setError(null); };

  const submit = async () => {
    setSaving(true);
    const problem = await run({ action: "savePerson", id: person?.id ?? null, person: { ...draft, telegramId: Number(telegramId) }, placement: canPlace && number ? { number, kind } : null }, a.duplicates.person);
    setSaving(false);
    if (problem) setError(problem); else onClose();
  };

  return (
    <Editor title={a.editPerson} a={a} saving={saving} error={error} onSubmit={submit} onClose={onClose}>
      <Field label={a.name}>{(id) => <input id={id} required maxLength={80} autoComplete="off" className={fieldClass} value={draft.displayName} onChange={(e) => set({ displayName: e.target.value })} />}</Field>
      <Field label={a.telegramId} hint={a.telegramIdHint}>{(id) => (
        <input id={id} required inputMode="numeric" pattern="[1-9][0-9]{0,15}" autoComplete="off" disabled={isLocked} className={`${fieldClass} disabled:opacity-60`} value={telegramId} onChange={(e) => { setTelegramId(e.target.value.replace(/\D/g, "")); setError(null); }} />
      )}</Field>
      {canPlace && (
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label={a.editRoom}>{(id) => (
              <>
                <input id={id} list={`${id}-rooms`} maxLength={20} autoComplete="off" className={fieldClass} value={roomNumber} onChange={(e) => { setRoomNumber(e.target.value); setError(null); }} />
                <datalist id={`${id}-rooms`}>{state.rooms.filter((r) => r.isActive).map((r) => <option key={r.id} value={r.number} />)}</datalist>
              </>
            )}</Field>
            <Field label={a.responsibility}>{(id) => (
              <select id={id} disabled={!number} className={`${selectClass} disabled:opacity-60`} value={kind} onChange={(e) => setKind(e.target.value as Placement["kind"])}>
                <option value="primary">{a.primaryShort}</option>
                <option value="backup">{a.backupShort}</option>
              </select>
            )}</Field>
          </div>
          {roomHint && <p className="text-sm break-words text-soft">{roomHint}</p>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={a.role}>{(id) => (
          <select id={id} disabled={isLocked || isBrowser} className={`${selectClass} disabled:opacity-60`} value={draft.role} onChange={(e) => set({ role: e.target.value as Person["role"] })}>
            <option value="employee">{a.roles.employee}</option>
            <option value="admin">{a.roles.admin}</option>
          </select>
        )}</Field>
        <Field label={a.language}>{(id) => (
          <select id={id} className={selectClass} value={draft.locale} onChange={(e) => set({ locale: e.target.value as Locale })}>
            <option value="ru">Русский</option>
            <option value="ro">Română</option>
          </select>
        )}</Field>
      </div>
      {isBrowser ? <p className="text-sm text-soft">{a.telegramOnly}</p> : isMe && <p className="text-sm text-soft">{a.selfLockout}</p>}
      {state.panel?.isReady && person?.role === "admin" && person.isActive
        && (draft.role !== "admin" || !draft.isActive || telegramId !== String(person.telegramId)) && <p className="text-sm text-soft">{a.panelWillClose}</p>}
      {!isLocked && <Check label={a.personActive} checked={draft.isActive} onChange={(isActive) => set({ isActive })} />}
    </Editor>
  );
}

function Newcomers({ state, a, run, onAdd }: Props & { onAdd: (newcomer: Newcomer) => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="rounded-[1.75rem] bg-sky p-5">
      <h2 className="text-xl font-bold">{a.newcomers}</h2>
      <p className="mt-1">{a.newcomersHint}</p>
      <ul className="mt-3 flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:gap-x-12">
        {state.newcomers.map((person) => (
          <li key={person.telegramId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-[1_1_10rem]">
              <p className="text-lg font-bold break-words">{person.displayName}</p>
              <p className="text-sm break-words tabular-nums">{person.username && `@${person.username}, `}<span className="whitespace-nowrap">ID {person.telegramId}</span></p>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" className={primaryClass} aria-label={`${a.add}: ${person.displayName}`} onClick={() => onAdd(person)}>{a.add}</button>
              <button type="button" className="min-h-12 px-3 font-semibold" aria-label={`${a.hide}: ${person.displayName}`} onClick={async () => setError(await run({ action: "hideNewcomer", telegramId: person.telegramId }))}>{a.hide}</button>
            </div>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
    </section>
  );
}

export function People({ state, a, run }: Props) {
  const [editing, setEditing] = useState<{ person: SavedPerson | null; newcomer: Newcomer | null } | null>(null);
  return (
    <div className="flex flex-col gap-4">
      {state.newcomers.length > 0 && <Newcomers state={state} a={a} run={run} onAdd={(newcomer) => setEditing({ person: null, newcomer })} />}
      <button type="button" className={`${primaryClass} self-start`} onClick={() => setEditing({ person: null, newcomer: null })}>{a.addPerson}</button>
      <ul className={listClass}>
        {state.people.map((person) => {
          const rooms = state.rooms.filter((r) => r.primaryId === person.id || r.backupIds.includes(person.id)).map((r) => r.number);
          return (
            <li key={person.id} className={rowClass}>
              <div className={`min-w-0 ${person.isActive ? "" : "text-soft"}`}>
                <p className="text-lg font-bold break-words">{person.displayName}{person.id === state.me.id && <span className="ml-2 text-base font-semibold whitespace-nowrap text-soft">{a.you}</span>}</p>
                <p>{person.isActive ? a.roles[person.role] : a.noAccess}</p>
                {rooms.length > 0 && <p className="text-soft">{a.tabs.rooms}: {rooms.join(", ")}</p>}
                {person.isActive && !person.botConnected && <p className="text-sm text-bad">{a.notConnected}</p>}
                <p className="text-sm text-soft tabular-nums">{a.telegramId}: {person.telegramId}</p>
              </div>
              <button type="button" className={`${pillClass} shrink-0`} aria-label={`${a.edit}: ${person.displayName}`} onClick={() => setEditing({ person, newcomer: null })}>{a.edit}</button>
            </li>
          );
        })}
      </ul>
      {state.panel && <PanelAccess panel={state.panel} a={a} run={run} />}
      {editing && <PersonEditor {...editing} state={state} a={a} run={run} onClose={() => setEditing(null)} />}
    </div>
  );
}
