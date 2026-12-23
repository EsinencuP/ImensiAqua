// Connects the bot to a deployed site: npm run bot:setup -- https://example.vercel.app
import { tickSecret, webhookSecret } from "../src/server/webhook-secret.ts";

const token = process.env.TELEGRAM_BOT_TOKEN;
const site = process.argv[2] && new URL(process.argv[2]).origin;
if (!token || !site?.startsWith("https://")) {
  console.error("Set TELEGRAM_BOT_TOKEN in .env.local and pass the site address: npm run bot:setup -- https://...");
  process.exit(1);
}

async function call(method, body = {}) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

// An update without a message needs no answer, so this only checks that the site is deployed with the same token.
const webhook = `${site}/api/telegram`;
const probe = await fetch(webhook, {
  method: "POST", body: "{}",
  headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": webhookSecret(token) },
});
if (probe.status !== 200) {
  const reason = { 401: "the site uses another bot token", 404: "this version is not deployed yet", 500: "TELEGRAM_BOT_TOKEN is not set on the site" };
  console.error(`Nothing changed. ${webhook} answered ${probe.status}: ${reason[probe.status] ?? "unexpected answer"}.`);
  process.exit(1);
}

await call("setWebhook", { url: webhook, secret_token: webhookSecret(token), allowed_updates: ["message", "my_chat_member"] });
await call("setChatMenuButton", { menu_button: { type: "web_app", text: "ImensiAqua", web_app: { url: `${site}/` } } });
const { username } = await call("getMe");
console.log(`@${username} now answers through ${webhook}`);
if (process.argv.includes("--print-tick-secret")) console.log(`TICK_SECRET=${tickSecret(token)}`);
