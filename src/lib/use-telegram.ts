import { useEffect } from "react";
import { getTelegram } from "./client";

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
