import type { Locale } from "@/lib/contracts";
import { messages } from "@/lib/i18n";

export type RoomResult = { number: string; answer: { water: number } | null };

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Totals first, then rooms. "No water needed" and "no answer" are always listed apart. */
function summary(rooms: RoomResult[], label: {
  title: string; water: (n: number) => string; answered: (n: number, total: number) => string;
  room: (number: string, water: number) => string; notNeeded: string; noAnswer: string; note: string;
}): string {
  const answered = rooms.flatMap(({ number, answer }) => (answer ? [{ number, ...answer }] : []));
  const active = answered.filter(({ water }) => water > 0);
  const notNeeded = answered.filter(({ water }) => water === 0);
  const silent = rooms.filter(({ answer }) => !answer);
  const list = (items: { number: string }[]) => items.map(({ number }) => number).join(", ");
  return [
    [label.title, label.water(sum(active.map((r) => r.water))), label.answered(answered.length, rooms.length)],
    active.map((r) => label.room(r.number, r.water)),
    [notNeeded.length && `${label.notNeeded}: ${list(notNeeded)}`, silent.length && `${label.noAnswer}: ${list(silent)}`],
    [label.note],
  ].map((block) => block.filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
}

const ru = {
  order: "Заказать воду",
  openApp: "Открыть ImensiAqua",
  opened: (until: string) =>
    `💧 Коллеги, открыт приём заявок на воду!\n\nВыберите кабинет, укажите, сколько бутылей воды нужно. Если вода не нужна, отметьте это в приложении.\n\nПриём заявок до ${until}.`,
  reopened: (until: string) => `💧 Приём заявок на воду снова открыт до ${until}.`,
  groupReminder: (rooms: string[], until: string) => `⏰ Приём заявок на воду до ${until}.\n\nЕщё не ответили кабинеты: ${rooms.join(", ")}.`,
  reminder: (rooms: string[], until: string) =>
    `💧 ${rooms.length === 1 ? `Кабинет ${rooms[0]} ещё не ответил` : `Кабинеты ${rooms.join(", ")} ещё не ответили`} на сбор заявок.\n\nУкажите, сколько нужно воды, или отметьте, что вода не нужна. Приём заявок до ${until}.`,
  summary: (date: string, rooms: RoomResult[], isCorrected: boolean) => summary(rooms, {
    title: `📋 ${isCorrected ? "Исправленные итоги" : "Предварительные итоги"} сбора, ${date}`,
    water: (n) => `К заказу: ${messages.ru.water(n)}`, answered: (n, total) => `Ответили кабинеты: ${n} из ${total}`,
    room: (number, water) => `Кабинет ${number}: ${water}`,
    notNeeded: "Вода не нужна", noAnswer: "Нет ответа", note: "Приём заявок закрыт. Это ещё не подтверждение поставки.",
  }),
  delivery: (time: string | null, rooms: { number: string; water: number }[]) =>
    `🚚 Сегодня доставка воды${time ? `, ориентировочно в ${time}` : ""}.\n\nПожалуйста, вынесите пустые бутыли до приезда поставщика, столько же, сколько заказали:\n${rooms.map(({ number, water }) => `Кабинет ${number}: ${water}`).join("\n")}`,
  failures: (names: string[], group: boolean) => [
    "⚠️ Не все уведомления доставлены.",
    group && "Сообщение в общий чат не отправлено. Проверьте, что бот есть в чате и может писать.",
    names.length > 0 && `Не получили напоминание: ${names.join(", ")}. Свяжитесь с ними лично и попросите нажать «Старт» в боте.`,
  ].filter(Boolean).join("\n\n"),
  assigned: (room: string, isPrimary: boolean) =>
    `Вы ${isPrimary ? "отвечаете" : "замещаете ответственного"} за кабинет ${room}.\n\nКогда откроется приём заявок, укажите в приложении, сколько нужно воды, или отметьте, что вода не нужна.`,
  newcomer: (name: string, id: number) =>
    `👤 ${name}: новый человек в боте.\nTelegram ID: ${id}\n\nЧтобы дать доступ, откройте «Управление» → «Люди».`,
  openAdmin: "Открыть управление",
  groupConnected: "ImensiAqua подключён к этому чату. Здесь будут сообщения о сборе заявок на воду и доставке.",
};

type BotMessages = typeof ru;

const ro: BotMessages = {
  order: "Comandă apă",
  openApp: "Deschide ImensiAqua",
  opened: (until) =>
    `💧 Colegi, a început colectarea cererilor pentru apă!\n\nAlegeți biroul, indicați câte bidoane cu apă sunt necesare. Dacă nu aveți nevoie de apă, marcați acest lucru în aplicație.\n\nCererile se primesc până la ${until}.`,
  reopened: (until) => `💧 Cererile pentru apă se primesc din nou, până la ${until}.`,
  groupReminder: (rooms, until) => `⏰ Cererile pentru apă se primesc până la ${until}.\n\nÎncă nu au răspuns birourile: ${rooms.join(", ")}.`,
  reminder: (rooms, until) =>
    `💧 ${rooms.length === 1 ? `Biroul ${rooms[0]} încă nu a răspuns` : `Birourile ${rooms.join(", ")} încă nu au răspuns`} la colectarea cererilor.\n\nIndicați câtă apă este necesară sau marcați că nu aveți nevoie de apă. Cererile se primesc până la ${until}.`,
  summary: (date, rooms, isCorrected) => summary(rooms, {
    title: `📋 ${isCorrected ? "Totaluri corectate" : "Totaluri preliminare"}, ${date}`,
    water: (n) => `De comandat: ${messages.ro.water(n)}`, answered: (n, total) => `Birouri care au răspuns: ${n} din ${total}`,
    room: (number, water) => `Biroul ${number}: ${water}`,
    notNeeded: "Nu au nevoie de apă", noAnswer: "Fără răspuns", note: "Colectarea s-a încheiat. Aceasta nu este încă o confirmare a livrării.",
  }),
  delivery: (time, rooms) =>
    `🚚 Astăzi se livrează apa${time ? `, aproximativ la ${time}` : ""}.\n\nVă rugăm să scoateți bidoanele goale înainte de sosirea furnizorului, atâtea câte ați comandat:\n${rooms.map(({ number, water }) => `Biroul ${number}: ${water}`).join("\n")}`,
  failures: (names, group) => [
    "⚠️ Nu toate notificările au fost livrate.",
    group && "Mesajul în chatul comun nu a fost trimis. Verificați că botul este în chat și poate scrie.",
    names.length > 0 && `Nu au primit mementoul: ${names.join(", ")}. Contactați-i personal și rugați-i să apese „Start” în bot.`,
  ].filter(Boolean).join("\n\n"),
  assigned: (room, isPrimary) =>
    `${isPrimary ? "Sunteți responsabil" : "Înlocuiți responsabilul"} pentru biroul ${room}.\n\nCând începe colectarea cererilor, indicați în aplicație câtă apă este necesară sau marcați că nu aveți nevoie de apă.`,
  newcomer: (name, id) =>
    `👤 ${name}: persoană nouă în bot.\nTelegram ID: ${id}\n\nPentru a acorda acces, deschideți „Administrare” → „Angajați”.`,
  openAdmin: "Deschide administrarea",
  groupConnected: "ImensiAqua este conectat la acest chat. Aici vor apărea mesaje despre colectarea cererilor pentru apă și livrare.",
};

export const botMessages: Record<Locale, BotMessages> = { ru, ro };
