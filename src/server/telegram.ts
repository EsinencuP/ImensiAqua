import { z } from "zod";

export type SendResult = { status: "sent" } | { status: "retry" | "failed" | "unknown"; error: string };
export type Button = { text: string } & ({ url: string } | { web_app: { url: string } });
export type Telegram = {
  getBot(): Promise<{ username: string; hasMainApp: boolean }>;
  send(chatId: number, text: string, button?: Button): Promise<SendResult>;
};

/** A button that opens the Mini App. Telegram allows it only in private chats. */
export const appButton = (text: string, url: string): Button => ({ text, web_app: { url } });

const TIMEOUT_MS = 10_000;
const MAX_TEXT = 4096;
/** The request never reached Telegram, so repeating it cannot produce a duplicate. */
const NOT_CONNECTED = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);

const apiAnswer = z.object({ ok: z.boolean(), error_code: z.number().optional(), description: z.string().optional(), result: z.unknown().optional() });
const botInfo = z.object({ username: z.string(), has_main_web_app: z.boolean().optional() });

export function createTelegram(token: string): Telegram {
  const call = async (method: string, body: object) => {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return apiAnswer.parse(await response.json());
  };
  return {
    async getBot() {
      const answer = await call("getMe", {});
      if (!answer.ok) throw new Error(`getMe: ${answer.description}`);
      const bot = botInfo.parse(answer.result);
      return { username: bot.username, hasMainApp: bot.has_main_web_app ?? false };
    },
    async send(chatId, text, button) {
      try {
        const answer = await call("sendMessage", {
          chat_id: chatId, text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text,
          ...(button && { reply_markup: { inline_keyboard: [[button]] } }),
        });
        if (answer.ok) return { status: "sent" };
        const code = answer.error_code ?? 0;
        return { status: code === 429 || code >= 500 ? "retry" : "failed", error: `${code} ${answer.description ?? ""}`.trim() };
      } catch (error) {
        const code = (error as { cause?: { code?: string } }).cause?.code;
        return { status: code && NOT_CONNECTED.has(code) ? "retry" : "unknown", error: code ?? (error as Error).name };
      }
    },
  };
}
