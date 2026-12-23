"use client";

import { useRef, useState } from "react";
import type { AppState, ResponseCommand, RoomView } from "@/lib/contracts";
import type { Messages } from "@/lib/i18n";
import { EmptiesCounter, WaterCounter } from "./Counters";

type Props = {
  room: RoomView;
  limits: AppState["limits"];
  isOpen: boolean;
  saving: boolean;
  error: string | null;
  t: Messages;
  onSave: (command: ResponseCommand) => void;
};

const summary = (t: Messages, water: number, empties: number) =>
  [water > 0 ? t.water(water) : t.noWater, empties > 0 ? t.empties(empties) : ""].filter(Boolean).join(", ");

function Status({ room, isOpen, t }: Pick<Props, "room" | "isOpen" | "t">) {
  const { state, water, empties } = room.response;
  if (state === "none") return <p className="font-semibold">{isOpen ? t.noAnswer : t.noAnswerClosed}</p>;
  return (
    <>
      <p className="font-semibold text-ok">{water > 0 ? t.accepted : t.answered}</p>
      <p>{summary(t, water, empties)}</p>
    </>
  );
}

/** Remounted by its parent whenever the saved version changes, so the draft always starts from saved data. */
export function RoomOrder({ room, limits, isOpen, saving, error, t, onSave }: Props) {
  const { response, previous } = room;
  const [water, setWater] = useState(response.water);
  const [empties, setEmpties] = useState(response.empties);
  const cancelDialog = useRef<HTMLDialogElement>(null);

  const answered = response.state === "submitted";
  const changed = !answered || water !== response.water || empties !== response.empties;
  const submit = (w: number, e: number) =>
    onSave({ action: "submit", water: w, empties: e, expectedVersion: response.version });
  const noWaterLabel = (count: number) => (count > 0 ? t.returnsOnly(count) : t.noWater);

  const primary = "min-h-13 w-full rounded-full bg-action px-5 py-2 text-lg font-semibold text-on-action disabled:opacity-40";
  const secondary = "min-h-12 w-full rounded-full border border-line px-5 py-2 font-semibold disabled:opacity-50";

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3 px-5 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <section aria-live="polite" className="flex-[1_1_11rem]"><Status room={room} isOpen={isOpen} t={t} /></section>
          {isOpen && answered && (
            <button type="button" disabled={saving} className="min-h-11 shrink-0 font-semibold text-bad disabled:opacity-50" onClick={() => cancelDialog.current?.showModal()}>
              {t.cancel}
            </button>
          )}
        </div>

        {isOpen && (
          <>
            {previous && !answered && (
              <button
                type="button"
                disabled={saving}
                className="flex min-h-14 w-full items-center gap-3 rounded-full border border-line px-5 py-2 text-left leading-snug disabled:opacity-50"
                onClick={() => {
                  setWater(Math.min(previous.water, limits.water));
                  setEmpties(Math.min(previous.empties, limits.empties));
                }}
              >
                <svg viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="var(--outline)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" />
                </svg>
                <span>
                  <span className="block font-semibold">{t.repeat}</span>
                  <span className="block text-sm text-soft">{summary(t, previous.water, previous.empties)}</span>
                </span>
              </button>
            )}
            <WaterCounter value={water} max={limits.water} disabled={saving} t={t} onChange={setWater} />
            <EmptiesCounter value={empties} max={limits.empties} disabled={saving} t={t} onChange={setEmpties} />
            <p className="px-1 text-sm text-soft">{t.office}</p>
          </>
        )}
      </div>

      {(error || (isOpen && changed)) && (
        <div className="sticky bottom-0 flex flex-col gap-2 bg-bg px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {error && <p role="alert" className="text-bad">{error}</p>}
          {isOpen && changed && (
            <>
              {(!answered || water > 0) && (
                <button type="button" disabled={saving || water === 0} className={primary} onClick={() => submit(water, empties)}>
                  {saving ? t.saving : answered ? t.save : t.confirm}
                </button>
              )}
              {(!answered || water === 0) && (
                <button type="button" disabled={saving} className={answered ? primary : secondary} onClick={() => submit(0, empties)}>
                  {noWaterLabel(empties)}
                </button>
              )}
            </>
          )}
        </div>
      )}

      <dialog
        ref={cancelDialog}
        aria-labelledby="cancel-title"
        className="m-auto w-[min(24rem,calc(100vw-2.5rem))] rounded-[1.75rem] bg-bg p-5 text-ink backdrop:bg-navy/60"
      >
        <form method="dialog" className="flex flex-col gap-2.5">
          <h2 id="cancel-title" className="mb-1 text-lg font-semibold">{t.cancelTitle}</h2>
          {response.water > 0 && (
            <button className={secondary} onClick={() => submit(0, response.empties)}>{noWaterLabel(response.empties)}</button>
          )}
          <button className={secondary} onClick={() => onSave({ action: "withdraw", expectedVersion: response.version })}>{t.later}</button>
          <p className="text-center text-sm text-soft">{t.laterHint}</p>
          <button className="min-h-11 font-semibold">{t.back}</button>
        </form>
      </dialog>
    </div>
  );
}
