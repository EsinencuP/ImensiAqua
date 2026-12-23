"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { ApiError } from "@/lib/client";
import { locales, type Locale } from "@/lib/contracts";
import type { Messages } from "@/lib/i18n";
import { LogoMark } from "./LogoMark";

export type Failure = ApiError["body"];

/** Order and administration are two views of one app; only administrators see the switch. */
function ViewSwitch({ view, t }: { view: "order" | "admin"; t: Messages }) {
  // Keeps the development-only ?user= parameter when moving between views.
  const [search, setSearch] = useState("");
  useEffect(() => setSearch(window.location.search), []);
  const items = [{ id: "order", href: "/", label: t.viewOrder }, { id: "admin", href: "/admin", label: t.viewAdmin }] as const;
  return (
    <nav className="mt-3 flex max-w-xl rounded-full border border-line p-0.5">
      {items.map(({ id, href, label }) => (
        <Link
          key={id}
          href={`${href}${search}`}
          aria-current={view === id ? "page" : undefined}
          className={`grid min-h-11 flex-1 place-items-center rounded-full px-4 font-semibold ${view === id ? "bg-action text-on-action" : ""}`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

type TopBarProps = { locale: Locale; t: Messages; view: "order" | "admin"; isAdmin: boolean; onLocale: (locale: Locale) => void };

export function TopBar({ locale, t, view, isAdmin, onLocale }: TopBarProps) {
  return (
    <>
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2.5 text-lg font-bold"><LogoMark className="size-10" />ImensiAqua</p>
        <div role="group" aria-label={t.language} className="-mr-2 flex">
          {locales.map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-label={code === "ru" ? "Русский" : "Română"}
              aria-pressed={locale === code}
              className={`min-h-11 min-w-11 px-2 font-semibold uppercase ${locale === code ? "underline decoration-2 underline-offset-6" : "text-soft"}`}
              onClick={() => onLocale(code)}
            >
              {code}
            </button>
          ))}
        </div>
      </div>
      {isAdmin && <ViewSwitch view={view} t={t} />}
    </>
  );
}

export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-start gap-3 px-5 py-8">
      <h1 className="text-xl font-semibold">{title}</h1>
      {children}
    </div>
  );
}

export function FailureNotice({ failure, t, onRetry }: { failure: Failure; t: Messages; onRetry: () => void }) {
  if (failure.error === "unauthorized") return <Notice title={t.outside}><p className="text-soft">{t.outsideHint}</p></Notice>;
  if (failure.error === "forbidden") return <Notice title={t.adminOnly} />;
  if (failure.error === "unknown_user") {
    return (
      <Notice title={failure.isDisabled ? t.disabledUser : t.unknownUser}>
        <p className="text-soft">{failure.isDisabled ? t.disabledUserHint : t.unknownUserHint}</p>
        <p className="text-2xl font-semibold tabular-nums select-all">{failure.telegramId}</p>
      </Notice>
    );
  }
  return (
    <Notice title={t.loadFailed}>
      <button type="button" className="min-h-12 rounded-full bg-action px-5 font-semibold text-on-action" onClick={onRetry}>{t.retry}</button>
    </Notice>
  );
}
