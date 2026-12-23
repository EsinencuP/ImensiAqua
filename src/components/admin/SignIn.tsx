"use client";

import { useState } from "react";
import { ApiError, api } from "@/lib/client";
import type { AdminMessages } from "@/lib/i18n-admin";
import { Notice } from "../Shell";
import { Field, fieldClass, primaryClass } from "./ui";

/** The shared password of the panel. The browser remembers a successful sign-in. */
export function SignIn({ a, onDone }: { a: AdminMessages; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.signIn(password);
      await onDone();
    } catch (problem) {
      if (!(problem instanceof ApiError)) throw problem;
      const { error: code } = problem.body;
      setError(code === "unauthorized" ? a.wrongPassword : code === "rate_limited" ? a.tooManyAttempts : a.signInFailed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Notice title={a.signInTitle}>
      <form className="flex w-full max-w-sm flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <Field label={a.password}>{(id) => (
          <input id={id} type="password" required maxLength={100} autoComplete="current-password" className={fieldClass} value={password} onChange={(event) => { setPassword(event.target.value); setError(null); }} />
        )}</Field>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button className={`${primaryClass} self-start`} disabled={saving}>{saving ? a.signingIn : a.signIn}</button>
      </form>
      <p className="max-w-prose text-soft">{a.signInHint}</p>
    </Notice>
  );
}
