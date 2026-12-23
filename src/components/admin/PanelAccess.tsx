"use client";

import { useState } from "react";
import { MIN_PASSWORD, type AdminState } from "@/lib/contracts";
import type { AdminMessages } from "@/lib/i18n-admin";
import type { RunCommand } from "./AdminApp";
import { Field, fieldClass, pillClass } from "./ui";

type Props = { panel: NonNullable<AdminState["panel"]>; a: AdminMessages; run: RunCommand };

/** Sets the password of the panel on the website. Shown only in Telegram. */
export function PanelAccess({ panel, a, run }: Props) {
  const [password, setPassword] = useState("");
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const save = async (value: string | null) => {
    setSaving(true);
    const problem = await run({ action: "setPanelPassword", password: value });
    setSaving(false);
    setConfirming(false);
    if (!problem) setPassword("");
    setResult(problem ? { text: problem, ok: false } : { text: value ? a.passwordSaved : a.panelClosed, ok: true });
  };
  return (
    <section className="flex flex-col gap-3 rounded-[1.75rem] bg-mist p-5">
      <h2 className="text-xl font-bold">{a.panel}</h2>
      <p>{a.panelHint(window.location.host)}</p>
      <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void save(password); }}>
        <Field label={panel.isReady ? a.newPassword : a.password} hint={a.passwordHint(MIN_PASSWORD)}>{(id) => (
          <input id={id} required minLength={MIN_PASSWORD} maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false} className={`${fieldClass} max-w-sm`} value={password} onChange={(event) => { setPassword(event.target.value); setResult(null); }} />
        )}</Field>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button className={pillClass} disabled={saving}>{saving ? a.saving : a.savePassword}</button>
          {panel.isReady && (
            <button type="button" disabled={saving} className="min-h-12 font-semibold text-bad" onClick={() => (confirming ? void save(null) : setConfirming(true))}>
              {confirming ? a.confirmClosePanel : a.closePanel}
            </button>
          )}
        </div>
        {result && <p role="status" className={result.ok ? "text-ok" : "text-bad"}>{result.text}</p>}
      </form>
      <p className="text-sm text-soft">{panel.isReady ? a.panelSessions(panel.sessions) : a.panelNotReady}</p>
    </section>
  );
}
