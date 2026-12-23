"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, api, getTelegram } from "@/lib/client";
import { type AppState, type Locale, type ResponseCommand, type RoomResponse } from "@/lib/contracts";
import { formatDay, formatMoment, messages } from "@/lib/i18n";
import { useTelegramShell } from "@/lib/use-telegram";
import { RoomOrder } from "./RoomOrder";
import { RoomPicker } from "./RoomPicker";
import { FailureNotice, Notice, TopBar, type Failure } from "./Shell";

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [locale, setLocale] = useState<Locale>("ru");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [now, setNow] = useState(() => new Date(0));
  const t = messages[locale];
  useTelegramShell();

  const load = useCallback(async () => {
    try {
      const next = await api.state();
      const offset = Date.parse(next.serverNow) - Date.now();
      setClockOffset(offset);
      setNow(new Date(Date.now() + offset));
      setState(next);
      setFailure(null);
      return next;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setFailure(error.body);
      return null;
    }
  }, []);

  useEffect(() => {
    if (getTelegram()?.initDataUnsafe.user?.language_code === "ro") setLocale("ro");
    void load().then((first) => {
      if (!first) return;
      setLocale(first.locale);
      const preferred = first.rooms.find((room) => room.id === first.preferredRoomId);
      setRoomId((preferred ?? first.rooms[0])?.id ?? null);
    });
  }, [load]);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  // Colleagues may answer while the app is in the background.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date(Date.now() + clockOffset)), 1000);
    return () => clearInterval(timer);
  }, [clockOffset]);

  const cycle = state?.cycle ?? null;
  const room = state?.rooms.find((item) => item.id === roomId) ?? state?.rooms[0];
  const msLeft = cycle ? Date.parse(cycle.closesAt) - now.getTime() : 0;
  const isOpen = Boolean(cycle?.isOpen) && msLeft > 0;

  const chooseLocale = (next: Locale) => {
    setLocale(next);
    setSaveError(null);
    if (state) api.savePreferences({ locale: next }).catch(() => undefined);
  };
  const chooseRoom = (next: string) => {
    setRoomId(next);
    setSaveError(null);
    api.savePreferences({ preferredRoomId: next }).catch(() => undefined);
  };

  const save = async (command: ResponseCommand) => {
    if (!cycle || !room || saving) return;
    const showResponse = (response: RoomResponse) => setState((current) => current && {
      ...current,
      rooms: current.rooms.map((item) => (item.id === room.id ? { ...item, response } : item)),
    });
    setSaving(true);
    setSaveError(null);
    try {
      showResponse(await api.saveResponse(cycle.id, room.id, command));
      window.scrollTo({ top: 0 });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const { body } = error;
      if (body.error === "conflict" && body.current) showResponse(body.current);
      if (body.error === "closed") await load();
      setSaveError(
        body.error === "conflict" || body.error === "closed" || body.error === "network"
          ? t.errors[body.error] : t.errors.other,
      );
    } finally {
      setSaving(false);
    }
  };

  const minutes = Math.max(0, Math.ceil(msLeft / 60_000));

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <TopBar locale={locale} t={t} view="order" isAdmin={Boolean(state?.isAdmin)} onLocale={chooseLocale} />
        {state && room && (
          <div className="mt-3">
            <RoomPicker rooms={state.rooms} selected={room} disabled={saving} t={t} onChoose={chooseRoom} />
            <p className="mt-2 font-semibold">
              {!cycle ? t.noCycle
                : isOpen ? t.openUntil(formatMoment(locale, cycle.closesAt, now))
                : msLeft <= 0 ? t.closedAt(formatMoment(locale, cycle.closesAt, now)) : t.noCycle}
            </p>
            <p className="text-soft">
              {isOpen ? t.left(Math.floor(minutes / 60), minutes % 60)
                : state.nextOpensAt ? t.nextOpens(formatMoment(locale, state.nextOpensAt, now)) : t.nextUnknown}
            </p>
            {cycle?.deliveryDate && <p className="text-soft">{t.delivery(formatDay(locale, cycle.deliveryDate), cycle.deliveryTime)}</p>}
          </div>
        )}
      </header>

      {!state && !failure && <p role="status" className="px-5 py-8 text-soft">{t.loading}</p>}
      {!state && failure && <FailureNotice failure={failure} t={t} onRetry={() => { setFailure(null); void load(); }} />}
      {state && !room && <Notice title={t.noRooms}><p className="text-soft">{t.noRoomsHint}</p></Notice>}
      {state && room && cycle && (room.expected
        ? (
          <RoomOrder
            key={`${cycle.id}:${room.id}:${room.response.version}`}
            room={room} limits={state.limits} isOpen={isOpen} saving={saving} error={saveError} t={t} onSave={save}
          />
        )
        : isOpen && <Notice title={t.notExpected} />)}
    </main>
  );
}
