"use client";

import { useState } from "react";
import { ApiError, api } from "@/lib/client";
import type { AdminState, Locale, WebAccess } from "@/lib/contracts";
import { formatMoment } from "@/lib/i18n";
import type { AdminMessages } from "@/lib/i18n-admin";
import type { RunCommand } from "./AdminApp";
import { Field, fieldClass, pillClass, primaryClass } from "./ui";

type Props = { items: WebAccess[]; locale: Locale; a: AdminMessages; run: RunCommand; onState: (state: AdminState) => void };

function NewLink({ label, url, a }: { label: string; url: string; a: AdminMessages }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-control p-4">
      <p role="status" className="font-semibold break-words">{a.linkReady(label)}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input readOnly aria-label={a.linkReady(label)} className={fieldClass} value={url} onFocus={(event) => event.target.select()} />
        <button
          type="button" className={`${primaryClass} shrink-0`}
          onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}
        >
          {copied ? a.copied : a.copy}
        </button>
      </div>
      <p className="text-sm">{a.linkOnce}</p>
    </div>
  );
}

function AccessItem({ item, locale, a, run }: Omit<Props, "items" | "onState"> & { item: WebAccess }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const date = formatMoment(locale, item.expiresAt, new Date());
  return (
    <li className="flex items-center justify-between gap-4 border-t border-line py-3">
      <div className="min-w-0">
        <p className="font-bold break-words">{item.label}</p>
        <p className="text-sm text-soft">{item.isUsed ? a.linkActive(date) : a.linkWaiting(date)}</p>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </div>
      <button
        type="button" aria-label={`${confirming ? a.confirmRevoke : a.revoke} ${item.label}`}
        className="min-h-11 shrink-0 font-semibold text-bad"
        onClick={async () => { if (confirming) setError(await run({ action: "revokeAccess", id: item.id })); else setConfirming(true); }}
      >
        {confirming ? a.confirmRevoke : a.revoke}
      </button>
    </li>
  );
}

/** One-time links that open the panel in a browser without Telegram. */
export function Access({ items, locale, a, run, onState }: Props) {
  const [label, setLabel] = useState("");
  const [link, setLink] = useState<{ label: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const create = async () => {
    setSaving(true);
    setError(null);
    try {
      const { url, state } = await api.createAccess(label);
      setLink({ label: label.trim(), url });
      setLabel("");
      onState(state);
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      setError(problem.body.error === "network" ? a.network : a.other);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-[1.75rem] bg-mist p-5">
      <h2 className="text-xl font-bold">{a.access}</h2>
      <p>{a.accessHint}</p>
      <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(event) => { event.preventDefault(); void create(); }}>
        <div className="min-w-0 flex-1">
          <Field label={a.accessLabel}>{(id) => (
            <input id={id} required maxLength={60} autoComplete="off" placeholder={a.accessPlaceholder} className={fieldClass} value={label} onChange={(event) => setLabel(event.target.value)} />
          )}</Field>
        </div>
        <button className={`${pillClass} shrink-0`} disabled={saving}>{saving ? a.saving : a.createLink}</button>
      </form>
      {error && <p role="alert" className="text-bad">{error}</p>}
      {link && <NewLink key={link.url} {...link} a={a} />}
      <p className="text-sm text-soft">{a.accessWarning}</p>
      {items.length > 0 && <ul>{items.map((item) => <AccessItem key={item.id} item={item} locale={locale} a={a} run={run} />)}</ul>}
    </section>
  );
}
