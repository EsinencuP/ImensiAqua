"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import type { AdminCommand, AdminState, Locale } from "@/lib/contracts";
import { messages } from "@/lib/i18n";
import { adminMessages } from "@/lib/i18n-admin";
import { useTelegramShell } from "@/lib/use-telegram";
import { FailureNotice, TopBar, type Failure } from "../Shell";
import { People } from "./People";
import { Rooms } from "./Rooms";
import { Schedule } from "./Schedule";

/** Runs a command and returns a message to show, or null when it was saved. */
export type RunCommand = (command: AdminCommand, duplicateMessage?: string) => Promise<string | null>;

const TABS = ["schedule", "rooms", "people"] as const;

export function AdminApp() {
  const [state, setState] = useState<AdminState | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [locale, setLocale] = useState<Locale>("ru");
  const [tab, setTab] = useState<(typeof TABS)[number]>("schedule");
  const t = messages[locale];
  const a = adminMessages[locale];
  useTelegramShell();

  const load = useCallback(async () => {
    try {
      const next = await api.adminState();
      setState(next);
      setFailure(null);
      return next;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setFailure(error.body);
      return null;
    }
  }, []);

  useEffect(() => { void load().then((first) => { if (first) setLocale(first.me.locale); }); }, [load]);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const run: RunCommand = async (command, duplicateMessage) => {
    try {
      setState(await api.admin(command));
      return null;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      switch (error.body.error) {
        case "duplicate": return duplicateMessage ?? a.other;
        case "self_lockout": return a.selfLockout;
        case "invalid": return a.invalid;
        case "network": return a.network;
        default: return a.other;
      }
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col">
      <header className="px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-4">
        <TopBar
          locale={locale} t={t} view="admin" isAdmin={state !== null}
          onLocale={(next) => { setLocale(next); if (state) api.savePreferences({ locale: next }).catch(() => undefined); }}
        />
      </header>
      {!state && !failure && <p role="status" className="px-5 py-8 text-soft">{t.loading}</p>}
      {!state && failure && <FailureNotice failure={failure} t={t} onRetry={() => { setFailure(null); void load(); }} />}
      {state && (
        <div className="px-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
          <div role="group" aria-label={t.viewAdmin} className="mb-5 flex gap-5 border-b border-line">
            {TABS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                className={`-mb-px min-h-12 border-b-3 font-semibold ${tab === id ? "border-ink" : "border-transparent text-soft"}`}
                onClick={() => setTab(id)}
              >
                {a.tabs[id]}
              </button>
            ))}
          </div>
          {tab === "schedule" && <Schedule state={state} locale={locale} a={a} run={run} />}
          {tab === "rooms" && <Rooms state={state} a={a} run={run} />}
          {tab === "people" && <People state={state} a={a} run={run} />}
        </div>
      )}
    </main>
  );
}
