import type { Locale } from "./contracts";
import { OFFICE_TIME_ZONE } from "./office-time";

const TIME_ZONE = OFFICE_TIME_ZONE;
type Forms = { one: string; few: string; other: string };

function plural(locale: Locale, count: number, forms: Forms): string {
  const rule = new Intl.PluralRules(locale).select(count);
  return `${count} ${rule === "one" ? forms.one : rule === "few" ? forms.few : forms.other}`;
}

const ruBottles = (n: number) => plural("ru", n, { one: "бутыль", few: "бутыли", other: "бутылей" });
const ruEmpties = (n: number) => plural("ru", n, { one: "пустая", few: "пустые", other: "пустых" });
const roBottles = (n: number) => plural("ro", n, { one: "bidon", few: "bidoane", other: "de bidoane" });
const roEmpties = (n: number) => plural("ro", n, { one: "bidon gol", few: "bidoane goale", other: "de bidoane goale" });

const ru = {
  room: "Кабинет",
  chooseRoom: "Выберите кабинет",
  language: "Язык",
  openUntil: (time: string) => `Приём заявок до ${time}`,
  left: (h: number, m: number) => (h ? `Осталось ${h} ч ${m} мин` : `Осталось ${m} мин`),
  closedAt: (time: string) => `Приём закрыт ${time}`,
  noCycle: "Сейчас приём заявок не идёт",
  nextOpens: (time: string) => `Следующий приём откроется ${time}`,
  nextUnknown: "Дата следующего приёма ещё не назначена",
  delivery: (day: string, time: string | null) => `Доставка: ${day}${time ? `, ${time}` : ""}`,
  viewOrder: "Заявка",
  viewAdmin: "Управление",
  adminOnly: "Этот раздел доступен только администраторам",
  waterQuestion: "Сколько бутылей воды нужно?",
  emptiesQuestion: "Сколько пустых бутылей вернёте?",
  less: "Меньше",
  more: "Больше",
  noAnswer: "Кабинет ещё не ответил",
  noAnswerClosed: "Кабинет не ответил до закрытия приёма",
  accepted: "Заявка принята",
  answered: "Ответ принят",
  water: ruBottles,
  empties: (n: number) => `${ruEmpties(n)} к возврату`,
  noWater: "Вода не нужна",
  returnsOnly: (n: number) => `Вода не нужна, вернуть ${plural("ru", n, { one: "пустую", few: "пустые", other: "пустых" })}`,
  office: "Заявка уходит в офис. Общий заказ поставщику передаёт администратор.",
  repeat: "Повторить прошлый заказ",
  confirm: "Подтвердить заказ",
  save: "Сохранить изменения",
  saving: "Сохраняем…",
  cancel: "Отменить ответ",
  cancelTitle: "Что сделать с ответом кабинета?",
  later: "Отменить и ответить позже",
  laterHint: "Кабинет снова будет считаться неответившим.",
  back: "Оставить как есть",
  notExpected: "Этот кабинет не участвует в текущем сборе",
  noRooms: "За вами пока не закреплён кабинет",
  noRoomsHint: "Попросите администратора назначить вам кабинет.",
  loading: "Загружаем…",
  retry: "Попробовать снова",
  loadFailed: "Не удалось загрузить данные. Проверьте связь.",
  outside: "Откройте ImensiAqua из Telegram",
  outsideHint: "Вход работает только через Telegram. Если вы уже там, закройте приложение и откройте его заново.",
  unknownUser: "Вас ещё нет в списке сотрудников",
  unknownUserHint: "Передайте администратору этот Telegram ID:",
  errors: {
    conflict: "Ответ кабинета уже изменил другой сотрудник. Показаны актуальные данные, ваши изменения не сохранены.",
    closed: "Приём уже закрыт. Изменения не сохранены.",
    network: "Не удалось подтвердить сохранение. Проверьте связь и попробуйте ещё раз.",
    other: "Изменения не сохранены. Обновите приложение и попробуйте ещё раз.",
  },
};

export type Messages = typeof ru;

const ro: Messages = {
  room: "Biroul",
  chooseRoom: "Alegeți biroul",
  language: "Limba",
  openUntil: (time) => `Cererile se primesc până la ${time}`,
  left: (h, m) => (h ? `Au rămas ${h} h ${m} min` : `Au rămas ${m} min`),
  closedAt: (time) => `Cererile s-au închis ${time}`,
  noCycle: "Acum nu se primesc cereri",
  nextOpens: (time) => `Următoarea colectare începe ${time}`,
  nextUnknown: "Data următoarei colectări nu este stabilită",
  delivery: (day, time) => `Livrare: ${day}${time ? `, ${time}` : ""}`,
  viewOrder: "Cerere",
  viewAdmin: "Administrare",
  adminOnly: "Această secțiune este doar pentru administratori",
  waterQuestion: "Câte bidoane cu apă vă trebuie?",
  emptiesQuestion: "Câte bidoane goale returnați?",
  less: "Mai puțin",
  more: "Mai mult",
  noAnswer: "Biroul nu a răspuns încă",
  noAnswerClosed: "Biroul nu a răspuns până la închidere",
  accepted: "Cererea a fost primită",
  answered: "Răspunsul a fost primit",
  water: roBottles,
  empties: (n) => `${roEmpties(n)} de returnat`,
  noWater: "Nu avem nevoie de apă",
  returnsOnly: (n) => `Fără apă, returnăm ${roEmpties(n)}`,
  office: "Cererea ajunge la administrator, care transmite furnizorului comanda comună.",
  repeat: "Repetă comanda anterioară",
  confirm: "Confirmă comanda",
  save: "Salvează modificările",
  saving: "Se salvează…",
  cancel: "Anulează răspunsul",
  cancelTitle: "Ce facem cu răspunsul biroului?",
  later: "Anulează și răspunde mai târziu",
  laterHint: "Biroul va apărea din nou fără răspuns.",
  back: "Lasă așa cum este",
  notExpected: "Acest birou nu participă la colectarea curentă",
  noRooms: "Nu aveți încă un birou atribuit",
  noRoomsHint: "Rugați administratorul să vă atribuie un birou.",
  loading: "Se încarcă…",
  retry: "Încearcă din nou",
  loadFailed: "Datele nu au putut fi încărcate. Verificați conexiunea.",
  outside: "Deschideți ImensiAqua din Telegram",
  outsideHint: "Autentificarea funcționează doar prin Telegram. Dacă sunteți deja acolo, închideți aplicația și deschideți-o din nou.",
  unknownUser: "Nu sunteți încă în lista angajaților",
  unknownUserHint: "Transmiteți administratorului acest Telegram ID:",
  errors: {
    conflict: "Alt angajat a modificat deja răspunsul. Vedeți datele actuale, modificările dvs. nu s-au salvat.",
    closed: "Colectarea s-a închis. Modificările nu s-au salvat.",
    network: "Salvarea nu a putut fi confirmată. Verificați conexiunea și încercați din nou.",
    other: "Modificările nu s-au salvat. Reîncărcați aplicația și încercați din nou.",
  },
};

export const messages: Record<Locale, Messages> = { ru, ro };

const dayKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date);

/** Office time; the date is added only when it is not today. */
export function formatMoment(locale: Locale, iso: string, now: Date): string {
  const date = new Date(iso);
  const time = new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  if (dayKey(date) === dayKey(now)) return time;
  const day = new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, day: "numeric", month: "long" }).format(date);
  return `${day}, ${time}`;
}

/** Formats a calendar date (YYYY-MM-DD) without shifting it between time zones. */
export function formatDay(locale: Locale, day: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
    .format(new Date(`${day}T00:00:00Z`));
}
