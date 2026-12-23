"use client";

import { useEffect, useState } from "react";
import { isInTelegram } from "@/lib/client";
import { AdminApp } from "./admin/AdminApp";
import { App } from "./App";

/** One address for everyone: the order screen inside Telegram, the admin panel in a browser. */
export function Home() {
  const [view, setView] = useState<"order" | "panel" | null>(null);
  useEffect(() => setView(isInTelegram() ? "order" : "panel"), []);
  return view === "order" ? <App /> : view === "panel" ? <AdminApp /> : null;
}
