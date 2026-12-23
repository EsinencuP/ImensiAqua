"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, isInTelegram } from "@/lib/client";
import type { AdminCommand, AdminState, Locale } from "@/lib/contracts";
import { messages } from "@/lib/i18n";
import { adminMessages } from "@/lib/i18n-admin";
import { useChangeGuard, useRefresh, useTelegramShell } from "@/lib/use-telegram";
import { FailureNotice, TopBar, type Failure } from "../Shell";
import { Collection } from "./Collection";
import { People } from "./People";
import { Rooms } from "./Rooms";
import { Schedule } from "./Schedule";
import { SignIn } from "./SignIn";

/** Runs a command and returns a message to show, or null when it was saved. */
export type RunCommand = (command: AdminCommand, duplicateMessage?: string) => Promise<string | null>;

const TABS = ["collection", "schedule", "rooms", "people"] as const;
const LOCALE_KEY = "locale";
export type Tab = (typeof TABS)[number];

export function AdminApp() {
  const [state, setState] = useState<AdminState | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [locale, setLocale] = useState<Locale>("ru");
  const [tab, setTab] = useState<Tab>("collection");
  const t = messages[locale];
  const a = adminMessages[locale];
  const guard = useChangeGuard();
  const isStarted = useRef(false);
  useTelegramShell();

  const load = useCallback(async () => {
    const isCurrent = guard.begin();
    try {
      const next = await api.adminState();
      if (!isCurrent()) return;
      setState(next);
      setFailure(null);
      if (!isStarted.current && next.me.id) setLocale(next.me.locale);
      isStarted.current = true;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setFailure(error.body);
      if (error.body.error === "unauthorized") setState(null);
    }
  }, [guard]);

  useEffect(() => {
    // The panel on the website belongs to nobody, so each browser keeps its own language.
    if (!isInTelegram() && localStorage.getItem(LOCALE_KEY) === "ro") setLocale("ro");
    void load();
  }, [load]);
  useRefresh(load);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const run: RunCommand = async (command, duplicateMessage) => {
    guard.changed();
    try {
      setState(await api.admin(command));
      return null;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      switch (error.body.error) {
        case "duplicate": return duplicateMessage ?? a.other;
        case "self_lockout": return a.selfLockout;
        case "telegram_only": return a.telegramOnly;
        case "unauthorized": setState(null); setFailure(error.body); return a.other;
        case "room_disabled": return a.roomDisabled;
        case "conflict": void load(); return a.conflict;
        case "invalid": return a.invalid;
        case "network": return a.network;
        default: return a.other;
      }
    } finally {
      guard.changed();
    }
  };

  const isBrowser = state !== null && state.panel === null;
  const signOut = async () => {
    await api.signOut().catch(() => undefined);
    setState(null);
    void load();
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col lg:max-w-6xl">
      <header className="px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-4">
        <TopBar
          locale={locale} t={t} view="admin" isAdmin={state !== null && !isBrowser}
          onLocale={(next) => {
            setLocale(next);
            if (!isInTelegram()) localStorage.setItem(LOCALE_KEY, next);
            else if (state) api.savePreferences({ locale: next }).catch(() => undefined);
          }}
        />
      </header>
      {!state && !failure && <p role="status" className="px-5 py-8 text-soft">{t.loading}</p>}
      {!state && failure && (failure.error === "unauthorized" && !isInTelegram()
        ? <SignIn a={a} onDone={load} />
        : <FailureNotice failure={failure} t={t} onRetry={() => { setFailure(null); void load(); }} />)}
      {state && (
        <div className="px-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
          <div role="group" aria-label={t.viewAdmin} className="mb-5 flex flex-wrap gap-x-4 border-b border-line max-[359px]:gap-x-2 max-[359px]:text-sm sm:gap-x-6">
            {TABS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                className={`-mb-px min-h-12 min-w-11 border-b-3 font-semibold ${tab === id ? "border-ink" : "border-transparent text-soft"}`}
                onClick={() => setTab(id)}
              >
                {a.tabs[id]}
              </button>
            ))}
            {isBrowser && <button type="button" className="ml-auto min-h-12 font-semibold text-soft" onClick={() => void signOut()}>{a.signOut}</button>}
          </div>
          {tab === "collection" && <Collection state={state} locale={locale} a={a} run={run} onTab={setTab} />}
          {tab === "schedule" && <Schedule state={state} locale={locale} a={a} run={run} />}
          {tab === "rooms" && <Rooms state={state} a={a} run={run} />}
          {tab === "people" && <People state={state} a={a} run={run} />}
        </div>
      )}
    </main>
  );
}
