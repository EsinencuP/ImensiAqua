import { useEffect, useRef } from "react";
import { getTelegram } from "./client";

/** Colleagues change shared data, so an open screen refreshes itself while it is visible. */
const REFRESH_MS = 30_000;
export function useRefresh(load: () => Promise<unknown>) {
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
}

/** Marks saved changes, so a refresh that started before one of them cannot bring old data back. */
export function useChangeGuard() {
  const changes = useRef(0);
  return useRef({
    begin: () => { const seen = changes.current; return () => seen === changes.current; },
    changed: () => { changes.current += 1; },
  }).current;
}

/** Announces readiness to Telegram and follows its theme, or the system theme in a browser. */
export function useTelegramShell() {
  useEffect(() => {
    const telegram = getTelegram();
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const theme = telegram?.initData ? telegram.colorScheme : dark.matches ? "dark" : "light";
      document.documentElement.dataset.theme = theme;
      if (telegram?.initData && telegram.isVersionAtLeast("6.9")) {
        telegram.setHeaderColor(theme === "dark" ? "#04152f" : "#ffffff");
      }
    };
    applyTheme();
    telegram?.ready();
    telegram?.expand();
    telegram?.onEvent("themeChanged", applyTheme);
    dark.addEventListener("change", applyTheme);
    return () => {
      telegram?.offEvent("themeChanged", applyTheme);
      dark.removeEventListener("change", applyTheme);
    };
  }, []);
}
