import type { AdminCommand, AdminState, AppState, ErrorBody, PreferencesPatch, ResponseCommand, RoomResponse } from "./contracts";

type TelegramWebApp = {
  initData: string;
  colorScheme: "light" | "dark";
  initDataUnsafe: { user?: { language_code?: string } };
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  setHeaderColor(color: string): void;
  openTelegramLink(url: string): void;
  onEvent(event: "themeChanged", handler: () => void): void;
  offEvent(event: "themeChanged", handler: () => void): void;
};

declare global {
  interface Window { Telegram?: { WebApp?: TelegramWebApp } }
}

export const getTelegram = () => window.Telegram?.WebApp;

/** In development every page acts as Telegram, except with ?user=web. */
export const isInTelegram = () => Boolean(getTelegram()?.initData)
  || (process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).get("user") !== "web");

export class ApiError extends Error {
  constructor(readonly body: ErrorBody | { error: "network" }) {
    super(body.error);
  }
}

let devInitData: Promise<string> | undefined;

async function getInitData(): Promise<string> {
  const real = getTelegram()?.initData;
  if (real || process.env.NODE_ENV !== "development") return real ?? "";
  // Development only: open /?user=1002 to act as another demo user.
  const user = new URLSearchParams(window.location.search).get("user") ?? "1001";
  // /?user=web behaves like a browser outside Telegram.
  if (user === "web") return "";
  devInitData ??= fetch(`/api/dev/init-data?user=${encodeURIComponent(user)}`)
    .then(async (response) => ((await response.json()) as { initData: string }).initData);
  return devInitData;
}

async function request<T>(path: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<T> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(path, {
      method,
      headers: { Authorization: `tma ${await getInitData()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    data = await response.json();
  } catch {
    throw new ApiError({ error: "network" });
  }
  if (!response.ok) throw new ApiError(data as ErrorBody);
  return data as T;
}

export const api = {
  state: () => request<AppState>("/api/me"),
  savePreferences: (patch: PreferencesPatch) => request<{ ok: true }>("/api/me", "PATCH", patch),
  adminState: () => request<AdminState>("/api/admin"),
  admin: (command: AdminCommand) => request<AdminState>("/api/admin", "POST", command),
  signIn: (password: string) => request<{ ok: true }>("/api/login", "POST", { password }),
  signOut: () => request<{ ok: true }>("/api/login", "DELETE"),
  saveResponse: (cycleId: string, roomId: string, command: ResponseCommand) =>
    request<RoomResponse>(`/api/cycles/${cycleId}/rooms/${roomId}/response`, "PUT", command),
};
