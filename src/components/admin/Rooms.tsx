"use client";

import { useState } from "react";
import type { AdminState, Room } from "@/lib/contracts";
import type { AdminMessages } from "@/lib/i18n-admin";
import type { RunCommand } from "./AdminApp";
import { Check, Editor, Field, fieldClass, pillClass, primaryClass } from "./ui";

type Props = { state: AdminState; a: AdminMessages; run: RunCommand };
type SavedRoom = AdminState["rooms"][number];

function RoomEditor({ room, state, a, run, onClose }: Props & { room: SavedRoom | null; onClose: () => void }) {
  const [draft, setDraft] = useState<Room>(() => {
    if (room) { const { id: _, ...fields } = room; return fields; }
    return { number: "", floor: null, department: null, isActive: true, primaryId: null, backupIds: [] };
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Room>) => { setDraft((current) => ({ ...current, ...patch })); setError(null); };
  // People without access stay visible only where they are already assigned.
  const people = state.people.filter((p) => p.isActive || p.id === draft.primaryId || draft.backupIds.includes(p.id));

  const submit = async () => {
    setSaving(true);
    const problem = await run({ action: "saveRoom", id: room?.id ?? null, room: draft }, a.duplicates.room);
    setSaving(false);
    if (problem) setError(problem); else onClose();
  };

  return (
    <Editor title={a.editRoom} a={a} saving={saving} error={error} onSubmit={submit} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={a.number}>{(id) => <input id={id} required maxLength={20} autoComplete="off" className={fieldClass} value={draft.number} onChange={(e) => set({ number: e.target.value })} />}</Field>
        <Field label={a.floor} hint={a.optional}>{(id) => <input id={id} maxLength={80} autoComplete="off" className={fieldClass} value={draft.floor ?? ""} onChange={(e) => set({ floor: e.target.value || null })} />}</Field>
      </div>
      <Field label={a.department} hint={a.optional}>{(id) => <input id={id} maxLength={80} autoComplete="off" className={fieldClass} value={draft.department ?? ""} onChange={(e) => set({ department: e.target.value || null })} />}</Field>
      {people.length === 0 ? <p className="text-soft">{a.needPeople}</p> : (
        <>
          <Field label={a.primary}>{(id) => (
            <select id={id} className={fieldClass} value={draft.primaryId ?? ""} onChange={(e) => set({ primaryId: e.target.value || null, backupIds: draft.backupIds.filter((b) => b !== e.target.value) })}>
              <option value="">{a.nobody}</option>
              {people.map((person) => <option key={person.id} value={person.id}>{person.displayName}</option>)}
            </select>
          )}</Field>
          <fieldset>
            <legend className="mb-1 font-semibold">{a.backups}</legend>
            {people.filter((person) => person.id !== draft.primaryId).map((person) => (
              <Check
                key={person.id} label={person.displayName} checked={draft.backupIds.includes(person.id)}
                onChange={(on) => set({ backupIds: on ? [...draft.backupIds, person.id] : draft.backupIds.filter((b) => b !== person.id) })}
              />
            ))}
          </fieldset>
        </>
      )}
      <Check label={a.roomActive} checked={draft.isActive} onChange={(isActive) => set({ isActive })} />
    </Editor>
  );
}

function Limits({ state, a, run }: Props) {
  const [draft, setDraft] = useState({ water: String(state.limits.water), empties: String(state.limits.empties) });
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const input = (key: "water" | "empties", label: string) => (
    <Field label={label}>{(id) => (
      <input id={id} type="number" inputMode="numeric" min={1} max={1000} required className={fieldClass} value={draft[key]} onChange={(e) => { setDraft({ ...draft, [key]: e.target.value }); setResult(null); }} />
    )}</Field>
  );
  return (
    <form
      className="flex flex-col gap-3 rounded-[1.75rem] bg-mist p-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        const problem = await run({ action: "saveLimits", limits: { water: Number(draft.water), empties: Number(draft.empties) } });
        setSaving(false);
        setResult(problem ? { text: problem, ok: false } : { text: a.saved, ok: true });
      }}
    >
      <h2 className="text-xl font-bold">{a.limits}</h2>
      <div className="grid grid-cols-2 items-end gap-3">{input("water", a.limitWater)}{input("empties", a.limitEmpties)}</div>
      <div className="flex items-center gap-4">
        <button className={pillClass} disabled={saving}>{saving ? a.saving : a.save}</button>
        <p role="status" className={result?.ok ? "text-ok" : "text-bad"}>{result?.text}</p>
      </div>
    </form>
  );
}

export function Rooms({ state, a, run }: Props) {
  const [editing, setEditing] = useState<SavedRoom | "new" | null>(null);
  const nameOf = (id: string) => state.people.find((person) => person.id === id)?.displayName ?? "";
  return (
    <div className="flex flex-col gap-4">
      <button type="button" className={`${primaryClass} self-start`} onClick={() => setEditing("new")}>{a.addRoom}</button>
      {state.rooms.length === 0 && <p className="font-semibold">{a.noRooms}</p>}
      <ul className="divide-y divide-line">
        {state.rooms.map((room) => (
          <li key={room.id} className="flex items-center justify-between gap-4 py-3">
            <div className={`min-w-0 ${room.isActive ? "" : "text-soft"}`}>
              <p className="text-lg font-bold">
                {room.number}{!room.isActive && <span className="ml-2 text-base font-semibold">{a.disabled}</span>}
              </p>
              {(room.floor || room.department) && (
                <p className="text-sm text-soft">{[room.floor && `${a.floor} ${room.floor}`, room.department].filter(Boolean).join(", ")}</p>
              )}
              <p className="break-words">{a.primary}: {room.primaryId ? nameOf(room.primaryId) : <span className="text-bad">{a.nobody.toLocaleLowerCase()}</span>}</p>
              {room.backupIds.length > 0 && <p className="break-words text-soft">{a.backups}: {room.backupIds.map(nameOf).join(", ")}</p>}
            </div>
            <button type="button" className={`${pillClass} shrink-0`} aria-label={`${a.edit}: ${room.number}`} onClick={() => setEditing(room)}>{a.edit}</button>
          </li>
        ))}
      </ul>
      <Limits state={state} a={a} run={run} />
      {editing && <RoomEditor room={editing === "new" ? null : editing} state={state} a={a} run={run} onClose={() => setEditing(null)} />}
    </div>
  );
}
