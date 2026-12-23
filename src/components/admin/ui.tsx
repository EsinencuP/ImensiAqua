"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import type { AdminMessages } from "@/lib/i18n-admin";

export const fieldClass = "min-h-12 w-full min-w-0 rounded-2xl border border-line bg-bg px-4";
export const selectClass = "min-h-12 w-full min-w-0 rounded-2xl border border-line bg-bg pr-8 pl-3 max-[359px]:text-sm sm:pl-4";
export const pillClass = "min-h-12 rounded-full border border-line px-5 py-2 font-semibold disabled:opacity-50";
export const primaryClass = "min-h-12 rounded-full bg-action px-6 py-2 font-semibold text-on-action disabled:opacity-50";

/** A directory list: one column on a phone, two on a computer. */
export const listClass = "border-t border-line lg:grid lg:grid-cols-2 lg:gap-x-12";
export const rowClass = "flex items-center justify-between gap-4 border-b border-line py-3";

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">{label}</label>
      {children(id)}
      {hint && <p className="text-sm text-soft">{hint}</p>}
    </div>
  );
}

export function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input type="checkbox" className="size-5 shrink-0 accent-(--action)" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

type EditorProps = {
  title: string; a: AdminMessages; saving: boolean; error: string | null;
  onSubmit: () => void; onClose: () => void; children: ReactNode; extra?: ReactNode;
};

/** Modal form. It mounts open and reports every way of closing through onClose. */
export function Editor({ title, a, saving, error, onSubmit, onClose, children, extra }: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(34rem,calc(100vw-1rem))] max-w-none overflow-y-auto rounded-[1.75rem] bg-bg text-ink backdrop:bg-navy/60"
    >
      <form className="flex flex-col gap-5 px-5 pt-5" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
        <h2 id={titleId} className="text-xl font-bold">{title}</h2>
        {children}
        {extra}
        <div className="sticky bottom-0 -mx-5 flex flex-col gap-2 bg-bg px-5 pt-3 pb-5">
          {error && <p role="alert" className="text-bad">{error}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={`${pillClass} px-2`} disabled={saving} onClick={() => dialog.current?.close()}>{a.cancel}</button>
            <button className={`${primaryClass} px-2`} disabled={saving}>{saving ? a.saving : a.save}</button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
