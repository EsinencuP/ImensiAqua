"use client";

import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client";
import type { Locale } from "@/lib/contracts";
import { messages } from "@/lib/i18n";
import { adminMessages } from "@/lib/i18n-admin";
import { useTelegramShell } from "@/lib/use-telegram";
import { Notice, TopBar } from "../Shell";
import { primaryClass } from "./ui";

/** Opening the link changes nothing: it is spent only by the button, so previews and scanners cannot use it up. */
export function SignIn() {
  const [locale, setLocale] = useState<Locale>("ru");
  const [token, setToken] = useState<string | null>(null);
  const [problem, setProblem] = useState<"invalid" | "network" | null>(null);
  const [saving, setSaving] = useState(false);
  const a = adminMessages[locale];
  useTelegramShell();
  useEffect(() => { setToken(window.location.hash.slice(1)); }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const signIn = async () => {
    setSaving(true);
    setProblem(null);
    try {
      await api.signIn(token ?? "");
      window.location.replace(`/admin${window.location.search}`);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.body.error === "network" || error.body.error === "internal" ? "network" : "invalid");
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-4">
        <TopBar locale={locale} t={messages[locale]} view="admin" isAdmin={false} onLocale={setLocale} />
      </header>
      {token === "" || problem === "invalid" ? (
        <Notice title={a.linkInvalid}><p className="text-soft">{a.linkInvalidHint}</p></Notice>
      ) : (
        <Notice title={a.signInTitle}>
          <p className="text-soft">{a.signInHint}</p>
          {problem === "network" && <p role="alert" className="text-bad">{messages[locale].loadFailed}</p>}
          <button type="button" className={primaryClass} disabled={saving || !token} onClick={() => void signIn()}>{a.signIn}</button>
        </Notice>
      )}
    </main>
  );
}
