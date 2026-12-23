import type { Locale } from "@/lib/contracts";
import { messages } from "@/lib/i18n";

export type RoomResult = { number: string; answer: { water: number; empties: number } | null };

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Totals first, then rooms. "No water needed" and "no answer" are always listed apart. */
function summary(rooms: RoomResult[], label: {
  title: string; water: (n: number) => string; empties: string; answered: (n: number, total: number) => string;
  room: (number: string, water: number, empties: number) => string; notNeeded: string; noAnswer: string; note: string;
}): string {
  const answered = rooms.flatMap(({ number, answer }) => (answer ? [{ number, ...answer }] : []));
  const active = answered.filter(({ water, empties }) => water || empties);
  const notNeeded = answered.filter(({ water, empties }) => !water && !empties);
  const silent = rooms.filter(({ answer }) => !answer);
  const list = (items: { number: string }[]) => items.map(({ number }) => number).join(", ");
  return [
    [label.title, label.water(sum(active.map((r) => r.water))), `${label.empties}: ${sum(active.map((r) => r.empties))}`, label.answered(answered.length, rooms.length)],
    active.map((r) => label.room(r.number, r.water, r.empties)),
    [notNeeded.length && `${label.notNeeded}: ${list(notNeeded)}`, silent.length && `${label.noAnswer}: ${list(silent)}`],
    [label.note],
  ].map((block) => block.filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
}

const ru = {
  order: "Заказать воду",
  openApp: "Открыть ImensiAqua",
  opened: (until: string) =>
    `💧 Коллеги, открыт приём заявок на воду!\n\nВыберите кабинет, укажите, сколько бутылей нужно и сколько пустых вернёте. Если вода не нужна, отметьте это в приложении.\n\nПриём заявок до ${until}.`,
  reopened: (until: string) => `💧 Приём заявок на воду снова открыт до ${until}.`,
  groupReminder: (rooms: string[], until: string) => `⏰ Приём заявок на воду до ${until}.\n\nЕщё не ответили кабинеты: ${rooms.join(", ")}.`,
  reminder: (rooms: string[], until: string) =>
    `💧 ${rooms.length === 1 ? `Кабинет ${rooms[0]} ещё не ответил` : `Кабинеты ${rooms.join(", ")} ещё не ответили`} на сбор заявок.\n\nУкажите количество воды и пустых бутылей или отметьте, что вода не нужна. Приём заявок до ${until}.`,
  summary: (date: string, rooms: RoomResult[]) => summary(rooms, {
    title: `📋 Предварительные итоги сбора, ${date}`,
    water: (n) => `К заказу: ${messages.ru.water(n)}`, empties: "Пустых к возврату", answered: (n, total) => `Ответили кабинеты: ${n} из ${total}`,
    room: (number, water, empties) => `Кабинет ${number}: вода ${water}, пустые ${empties}`,
    notNeeded: "Вода не нужна", noAnswer: "Нет ответа", note: "Приём заявок закрыт. Это ещё не подтверждение поставки.",
  }),
  delivery: (time: string | null) =>
    `🚚 Сегодня доставка воды${time ? `, ориентировочно в ${time}` : ""}.\n\nПожалуйста, вынесите пустые бутыли до приезда поставщика.`,
  failures: (names: string[], group: boolean) => [
    "⚠️ Не все уведомления доставлены.",
    group && "Сообщение в общий чат не отправлено. Проверьте, что бот есть в чате и может писать.",
    names.length > 0 && `Не получили напоминание: ${names.join(", ")}. Свяжитесь с ними лично и попросите нажать «Старт» в боте.`,
  ].filter(Boolean).join("\n\n"),
  groupConnected: "ImensiAqua подключён к этому чату. Здесь будут сообщения о сборе заявок на воду и доставке.",
};

type BotMessages = typeof ru;

const ro: BotMessages = {
  order: "Comandă apă",
  openApp: "Deschide ImensiAqua",
  opened: (until) =>
    `💧 Colegi, a început colectarea cererilor pentru apă!\n\nAlegeți biroul, indicați câte bidoane sunt necesare și câte goale returnați. Dacă nu aveți nevoie de apă, marcați acest lucru în aplicație.\n\nCererile se primesc până la ${until}.`,
  reopened: (until) => `💧 Cererile pentru apă se primesc din nou, până la ${until}.`,
  groupReminder: (rooms, until) => `⏰ Cererile pentru apă se primesc până la ${until}.\n\nÎncă nu au răspuns birourile: ${rooms.join(", ")}.`,
  reminder: (rooms, until) =>
    `💧 ${rooms.length === 1 ? `Biroul ${rooms[0]} încă nu a răspuns` : `Birourile ${rooms.join(", ")} încă nu au răspuns`} la colectarea cererilor.\n\nIndicați cantitatea de apă și bidoanele goale sau marcați că nu aveți nevoie de apă. Cererile se primesc până la ${until}.`,
  summary: (date, rooms) => summary(rooms, {
    title: `📋 Totaluri preliminare, ${date}`,
    water: (n) => `De comandat: ${messages.ro.water(n)}`, empties: "Bidoane goale de returnat", answered: (n, total) => `Birouri care au răspuns: ${n} din ${total}`,
    room: (number, water, empties) => `Biroul ${number}: apă ${water}, goale ${empties}`,
    notNeeded: "Nu au nevoie de apă", noAnswer: "Fără răspuns", note: "Colectarea s-a încheiat. Aceasta nu este încă o confirmare a livrării.",
  }),
  delivery: (time) =>
    `🚚 Astăzi se livrează apa${time ? `, aproximativ la ${time}` : ""}.\n\nVă rugăm să scoateți bidoanele goale înainte de sosirea furnizorului.`,
  failures: (names, group) => [
    "⚠️ Nu toate notificările au fost livrate.",
    group && "Mesajul în chatul comun nu a fost trimis. Verificați că botul este în chat și poate scrie.",
    names.length > 0 && `Nu au primit mementoul: ${names.join(", ")}. Contactați-i personal și rugați-i să apese „Start” în bot.`,
  ].filter(Boolean).join("\n\n"),
  groupConnected: "ImensiAqua este conectat la acest chat. Aici vor apărea mesaje despre colectarea cererilor pentru apă și livrare.",
};

export const botMessages: Record<Locale, BotMessages> = { ru, ro };
