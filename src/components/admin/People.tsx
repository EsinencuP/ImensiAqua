"use client";

import { useState } from "react";
import type { AdminState, Locale, Person } from "@/lib/contracts";
import type { AdminMessages } from "@/lib/i18n-admin";
import type { RunCommand } from "./AdminApp";
import { Check, Editor, Field, fieldClass, pillClass, primaryClass } from "./ui";

type Props = { state: AdminState; a: AdminMessages; run: RunCommand };
type SavedPerson = AdminState["people"][number];

function PersonEditor({ person, state, a, run, onClose }: Props & { person: SavedPerson | null; onClose: () => void }) {
  const [draft, setDraft] = useState<Omit<Person, "telegramId">>(() => ({
    displayName: person?.displayName ?? "", role: person?.role ?? "employee",
    locale: person?.locale ?? "ru", isActive: person?.isActive ?? true,
  }));
  const [telegramId, setTelegramId] = useState(person ? String(person.telegramId) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isMe = person?.id === state.me.id;
  const set = (patch: Partial<typeof draft>) => { setDraft((current) => ({ ...current, ...patch })); setError(null); };

  const submit = async () => {
    setSaving(true);
    const problem = await run({ action: "savePerson", id: person?.id ?? null, person: { ...draft, telegramId: Number(telegramId) } }, a.duplicates.person);
    setSaving(false);
    if (problem) setError(problem); else onClose();
  };

  return (
    <Editor title={a.editPerson} a={a} saving={saving} error={error} onSubmit={submit} onClose={onClose}>
      <Field label={a.name}>{(id) => <input id={id} required maxLength={80} autoComplete="off" className={fieldClass} value={draft.displayName} onChange={(e) => set({ displayName: e.target.value })} />}</Field>
      <Field label={a.telegramId} hint={a.telegramIdHint}>{(id) => (
        <input id={id} required inputMode="numeric" pattern="[1-9][0-9]{0,15}" autoComplete="off" disabled={isMe} className={`${fieldClass} disabled:opacity-60`} value={telegramId} onChange={(e) => { setTelegramId(e.target.value.replace(/\D/g, "")); setError(null); }} />
      )}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={a.role}>{(id) => (
          <select id={id} disabled={isMe} className={`${fieldClass} disabled:opacity-60`} value={draft.role} onChange={(e) => set({ role: e.target.value as Person["role"] })}>
            <option value="employee">{a.roles.employee}</option>
            <option value="admin">{a.roles.admin}</option>
          </select>
        )}</Field>
        <Field label={a.language}>{(id) => (
          <select id={id} className={fieldClass} value={draft.locale} onChange={(e) => set({ locale: e.target.value as Locale })}>
            <option value="ru">Русский</option>
            <option value="ro">Română</option>
          </select>
        )}</Field>
      </div>
      {isMe ? <p className="text-sm text-soft">{a.selfLockout}</p>
        : <Check label={a.personActive} checked={draft.isActive} onChange={(isActive) => set({ isActive })} />}
    </Editor>
  );
}

export function People({ state, a, run }: Props) {
  const [editing, setEditing] = useState<SavedPerson | "new" | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <button type="button" className={`${primaryClass} self-start`} onClick={() => setEditing("new")}>{a.addPerson}</button>
      <ul className="divide-y divide-line">
        {state.people.map((person) => {
          const rooms = state.rooms.filter((r) => r.primaryId === person.id || r.backupIds.includes(person.id)).map((r) => r.number);
          return (
            <li key={person.id} className="flex items-center justify-between gap-4 py-3">
              <div className={`min-w-0 ${person.isActive ? "" : "text-soft"}`}>
                <p className="text-lg font-bold break-words">{person.displayName}{person.id === state.me.id && <span className="ml-2 text-base font-semibold text-soft">{a.you}</span>}</p>
                <p>{person.isActive ? a.roles[person.role] : a.noAccess}</p>
                {rooms.length > 0 && <p className="text-soft">{a.tabs.rooms}: {rooms.join(", ")}</p>}
                {person.isActive && !person.botConnected && <p className="text-sm text-bad">{a.notConnected}</p>}
                <p className="text-sm text-soft tabular-nums">{a.telegramId}: {person.telegramId}</p>
              </div>
              <button type="button" className={`${pillClass} shrink-0`} aria-label={`${a.edit}: ${person.displayName}`} onClick={() => setEditing(person)}>{a.edit}</button>
            </li>
          );
        })}
      </ul>
      {editing && <PersonEditor person={editing === "new" ? null : editing} state={state} a={a} run={run} onClose={() => setEditing(null)} />}
    </div>
  );
}
