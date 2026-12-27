/**
 * Texts of the Telegram menu bot (Stage 6): Uzbek first, Russian and English. Pure (no I/O).
 * Replies are short: emoji, a clear title and the key numbers; details live on the website (a link is added when APP_URL is set).
 */
import type { BotLang } from "./telegram-core";

type L3 = Record<BotLang, string>;
const t = (uz: string, ru: string, en: string): L3 => ({ uz, ru, en });
type Vars = Record<string, string | number>;
const fill = (s: string, v: Vars = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export const BT = {
  // ---- menu buttons (the key is also the action id)
  m_schedule: t("📅 Jadvalim", "📅 Моё расписание", "📅 My schedule"),
  m_homework: t("📝 Uy vazifalarim", "📝 Мои задания", "📝 My homework"),
  m_grades: t("⭐ Baholarim", "⭐ Мои оценки", "⭐ My grades"),
  m_attendance: t("✅ Davomatim", "✅ Моя посещаемость", "✅ My attendance"),
  m_pay: t("💳 Toʻlovim", "💳 Мои платежи", "💳 My payments"),
  m_receipt: t("🧾 Chek yuborish", "🧾 Отправить чек", "🧾 Send a receipt"),
  m_news: t("📢 Eʼlonlar", "📢 Объявления", "📢 Announcements"),
  p_kids: t("👨‍👩‍👧 Farzandlarim", "👨‍👩‍👧 Мои дети", "👨‍👩‍👧 My children"),
  p_attendance: t("✅ Davomat", "✅ Посещаемость", "✅ Attendance"),
  p_homework: t("📝 Uy vazifasi", "📝 Домашние задания", "📝 Homework"),
  p_grades: t("⭐ Baholar", "⭐ Оценки", "⭐ Grades"),
  p_pay: t("💳 Toʻlov va qarz", "💳 Оплата и долг", "💳 Payments and debt"),
  t_today: t("📅 Bugungi darslarim", "📅 Мои уроки сегодня", "📅 My lessons today"),
  t_groups: t("👥 Guruhlarim", "👥 Мои группы", "👥 My groups"),
  t_ungraded: t("📥 Tekshirilmagan vazifalar", "📥 Непроверенные работы", "📥 Work to review"),
  t_qr: t("📱 Davomat uchun QR", "📱 QR для посещаемости", "📱 QR for attendance"),
  a_today: t("📊 Bugun", "📊 Сегодня", "📊 Today"),
  a_debtors: t("💰 Qarzdorlar", "💰 Должники", "💰 Debtors"),
  a_receipts: t("🧾 Tekshirilmagan cheklar", "🧾 Непроверенные чеки", "🧾 Receipts to check"),
  a_new: t("🆕 Yangi oʻquvchilar", "🆕 Новые ученики", "🆕 New students"),
  u_settings: t("🔔 Bildirishnomalar", "🔔 Уведомления", "🔔 Notifications"),
  u_forgot: t("🔑 Parolni tiklash", "🔑 Сбросить пароль", "🔑 Reset password"),
  u_lang: t("🌐 Til", "🌐 Язык", "🌐 Language"),

  // ---- linking
  askLink: t(
    "👋 Salom! Hisobingizni ulash uchun quyidagi tugma orqali telefon raqamingizni ulashing.\n\nYoki administrator bergan bir martalik kodni shu yerga yozing.",
    "👋 Здравствуйте! Чтобы подключить аккаунт, поделитесь номером телефона кнопкой ниже.\n\nИли отправьте сюда одноразовый код, который дал администратор.",
    "👋 Hello! To connect your account, share your phone number with the button below.\n\nOr send the one-time code the administrator gave you.",
  ),
  noAccount: t(
    "🤷 Bu raqam bilan hisob topilmadi yoki u faol emas. Hisobni markaz ochadi: administrator bilan bogʻlaning.",
    "🤷 Аккаунт с этим номером не найден или не активен. Аккаунты открывает центр: свяжитесь с администратором.",
    "🤷 No active account has this number. The center opens accounts: please contact the administrator.",
  ),
  taken: t(
    "⚠️ Bu hisob boshqa Telegramga ulangan. Avval oʻsha yerda /stop bosing yoki administratorga murojaat qiling.",
    "⚠️ Этот аккаунт уже подключён к другому Telegram. Нажмите /stop там или обратитесь к администратору.",
    "⚠️ This account is already connected to another Telegram. Press /stop there or ask the administrator.",
  ),
  linkedHi: t("✅ Ulandi! Salom, {name}. Quyidagi menyudan foydalaning.", "✅ Подключено! Здравствуйте, {name}. Пользуйтесь меню ниже.", "✅ Connected! Hello, {name}. Use the menu below."),
  codeBad: t("❌ Kod yaroqsiz yoki muddati tugagan. Administratordan yangisini soʻrang.", "❌ Код недействителен или устарел. Попросите у администратора новый.", "❌ The code is invalid or expired. Ask the administrator for a new one."),
  codeTooMany: t("⏳ Juda koʻp urinish. Birozdan keyin qayta urinib koʻring.", "⏳ Слишком много попыток. Попробуйте позже.", "⏳ Too many tries. Please try again later."),
  notLinked: t("Avval hisobingizni ulang: /start", "Сначала подключите аккаунт: /start", "Please connect your account first: /start"),
  menuHint: t("Menyu:", "Меню:", "Menu:"),
  unknown: t("Quyidagi tugmalardan birini tanlang 👇", "Выберите одну из кнопок ниже 👇", "Please pick one of the buttons below 👇"),
  cancelled: t("Bekor qilindi.", "Отменено.", "Cancelled."),
  cancelBtn: t("✖️ Bekor qilish", "✖️ Отмена", "✖️ Cancel"),
  moreOnSite: t("🔗 Batafsil:", "🔗 Подробнее:", "🔗 Details:"),
  none: t("— hozircha yoʻq", "— пока нет", "— nothing yet"),
  weekdays: t("Yak,Dush,Sesh,Chor,Pay,Jum,Shan", "Вс,Пн,Вт,Ср,Чт,Пт,Сб", "Sun,Mon,Tue,Wed,Thu,Fri,Sat"),
  som: t("soʻm", "сум", "UZS"),
  room: t("xona", "каб.", "room"),

  // ---- student / parent views
  scheduleTitle: t("📅 Haftalik jadval", "📅 Расписание на неделю", "📅 Weekly schedule"),
  homeworkTitle: t("📝 Uy vazifalari", "📝 Домашние задания", "📝 Homework"),
  hwDue: t("muddat {d}", "срок {d}", "due {d}"),
  hwStatus: t("TODO:Bajarilmagan,OVERDUE:Muddati oʻtgan,SUBMITTED:Topshirilgan,LATE:Kech topshirilgan,GRADED:Baholangan,RETURNED:Qaytarilgan,MISSED:Topshirilmagan", "TODO:Не выполнено,OVERDUE:Просрочено,SUBMITTED:Сдано,LATE:Сдано с опозданием,GRADED:Оценено,RETURNED:Возвращено,MISSED:Не сдано", "TODO:To do,OVERDUE:Overdue,SUBMITTED:Handed in,LATE:Handed in late,GRADED:Graded,RETURNED:Returned,MISSED:Missed"),
  gradesTitle: t("⭐ Baholar", "⭐ Оценки", "⭐ Grades"),
  gradesHw: t("Uy vazifalari: oʻrtacha {avg}, topshirilgan {done}/{total}", "Домашние: средний {avg}, сдано {done}/{total}", "Homework: average {avg}, handed in {done}/{total}"),
  gradesQuiz: t("Testlar: oʻrtacha {avg}%", "Тесты: средний {avg}%", "Quizzes: average {avg}%"),
  attTitle: t("✅ Davomat", "✅ Посещаемость", "✅ Attendance"),
  attLine: t("Kelgan {p}, kelmagan {a}, kechikkan {l}", "Был {p}, пропуск {a}, опоздание {l}", "Present {p}, absent {a}, late {l}"),
  attRate: t("Davomat: {r}", "Посещаемость: {r}", "Attendance: {r}"),
  payTitle: t("💳 Toʻlov", "💳 Оплата", "💳 Payments"),
  payDebt: t("Qarz: {debt} {cur}", "Долг: {debt} {cur}", "Debt: {debt} {cur}"),
  payOverdue: t("shundan muddati oʻtgan: {x} {cur}", "из них просрочено: {x} {cur}", "of which overdue: {x} {cur}"),
  payClear: t("Qarz yoʻq 🎉", "Долгов нет 🎉", "No debt 🎉"),
  payNext: t("Keyingi toʻlov: {d} · {x} {cur}", "Следующий платёж: {d} · {x} {cur}", "Next payment: {d} · {x} {cur}"),
  payCredit: t("Avans: {x} {cur}", "Аванс: {x} {cur}", "Credit: {x} {cur}"),
  newsTitle: t("📢 Eʼlonlar", "📢 Объявления", "📢 Announcements"),
  kidsTitle: t("👨‍👩‍👧 Farzandlarim", "👨‍👩‍👧 Мои дети", "👨‍👩‍👧 My children"),
  noKids: t("Hozircha ulangan farzand yoʻq.", "Пока нет привязанных детей.", "No children are linked yet."),

  // ---- teacher
  todayTitle: t("📅 Bugungi darslar", "📅 Уроки сегодня", "📅 Today's lessons"),
  noLessonsToday: t("Bugun dars yoʻq 🙂", "Сегодня уроков нет 🙂", "No lessons today 🙂"),
  groupsTitle: t("👥 Guruhlarim", "👥 Мои группы", "👥 My groups"),
  studentsN: t("{n} oʻquvchi", "{n} уч.", "{n} students"),
  ungradedTitle: t("📥 Tekshirilmagan vazifalar", "📥 Непроверенные работы", "📥 Work to review"),
  ungradedNone: t("Hammasi tekshirilgan 🎉", "Всё проверено 🎉", "All reviewed 🎉"),
  ungradedLine: t("{n} ta ish", "{n} работ", "{n} to review"),
  qrText: t("📱 Davomat uchun QR sahifasini oching:", "📱 Откройте страницу с QR для посещаемости:", "📱 Open the attendance QR page:"),

  // ---- admin
  adminToday: t("📊 Bugun", "📊 Сегодня", "📊 Today"),
  adLessons: t("Darslar: {n}", "Уроков: {n}", "Lessons: {n}"),
  adPaid: t("Bugungi toʻlovlar: {x} {cur} ({n} ta)", "Платежей сегодня: {x} {cur} ({n})", "Payments today: {x} {cur} ({n})"),
  adReceipts: t("Tekshirilmagan cheklar: {n}", "Непроверенные чеки: {n}", "Receipts to check: {n}"),
  adNew: t("Yangi oʻquvchilar (7 kun): {n}", "Новые ученики (7 дней): {n}", "New students (7 days): {n}"),
  adNoGroup: t("Guruhsiz oʻquvchilar: {n}", "Ученики без группы: {n}", "Students without a group: {n}"),
  adDebt: t("Jami qarz: {x} {cur} ({n} qarzdor)", "Общий долг: {x} {cur} ({n} должн.)", "Total debt: {x} {cur} ({n} debtors)"),
  debtorsTitle: t("💰 Qarzdorlar (muddati oʻtgan)", "💰 Должники (просрочено)", "💰 Debtors (overdue)"),
  debtorsNone: t("Muddati oʻtgan qarz yoʻq 🎉", "Просроченных долгов нет 🎉", "No overdue debt 🎉"),
  newTitle: t("🆕 Yangi oʻquvchilar (7 kun)", "🆕 Новые ученики (7 дней)", "🆕 New students (7 days)"),
  newNone: t("Yangi oʻquvchi yoʻq.", "Новых учеников нет.", "No new students."),
  noGroup: t("guruhsiz", "без группы", "no group"),
  receiptsNone: t("Tekshiriladigan chek yoʻq 🎉", "Чеков на проверку нет 🎉", "No receipts to check 🎉"),
  receiptsHead: t("🧾 Tekshirilmagan cheklar: {n}. Birinchilari:", "🧾 Непроверенных чеков: {n}. Первые:", "🧾 Receipts to check: {n}. The first ones:"),

  // ---- receipts
  rcWho: t("Qaysi farzand uchun chek yuborasiz?", "За какого ребёнка отправляете чек?", "Which child is the receipt for?"),
  rcPhoto: t("🧾 Toʻlov chekining rasmini (yoki PDF faylini) yuboring.", "🧾 Отправьте фото чека (или PDF-файл).", "🧾 Send a photo (or a PDF file) of the payment receipt."),
  rcBadFile: t("❌ Faqat rasm yoki PDF (5 MB gacha) qabul qilinadi. Qayta yuboring.", "❌ Принимаются только фото или PDF (до 5 МБ). Отправьте ещё раз.", "❌ Only a photo or a PDF (up to 5 MB) is accepted. Please send it again."),
  rcAmount: t("💵 Toʻlov summasini yozing (soʻmda, masalan 450000).", "💵 Напишите сумму платежа (в сумах, например 450000).", "💵 Type the amount paid (in UZS, e.g. 450000)."),
  rcBadAmount: t("❌ Summa notoʻgʻri. Faqat raqam yozing (1 000 dan 100 000 000 gacha).", "❌ Неверная сумма. Напишите только число (от 1 000 до 100 000 000).", "❌ Invalid amount. Type a number only (1 000 to 100 000 000)."),
  rcMonth: t("📆 Qaysi oy uchun?", "📆 За какой месяц?", "📆 Which month is it for?"),
  rcSent: t("✅ Chek yuborildi: {amount} {cur}, {month}. Administrator tekshiradi, natijani shu yerda yozamiz.", "✅ Чек отправлен: {amount} {cur}, {month}. Администратор проверит, результат пришлём сюда.", "✅ Receipt sent: {amount} {cur}, {month}. The administrator will check it and we will tell you the result here."),
  rcFail: t("❌ Chekni yuborib boʻlmadi ({why}).", "❌ Не удалось отправить чек ({why}).", "❌ The receipt could not be sent ({why})."),
  rcWhy: t("duplicate:bunday chek allaqachon yuborilgan,tooMany:kutayotgan cheklar juda koʻp,futureDate:sana kelajakda,tooOld:sana juda eski,badMonth:oy notoʻgʻri,badFile:fayl mos emas,forbidden:ruxsat yoʻq,notFound:oʻquvchi topilmadi,invalid:maʼlumot notoʻgʻri", "duplicate:такой чек уже отправлен,tooMany:слишком много чеков на проверке,futureDate:дата в будущем,tooOld:дата слишком старая,badMonth:неверный месяц,badFile:файл не подходит,forbidden:нет доступа,notFound:ученик не найден,invalid:неверные данные", "duplicate:this receipt was already sent,tooMany:too many receipts waiting,futureDate:the date is in the future,tooOld:the date is too old,badMonth:wrong month,badFile:the file is not suitable,forbidden:not allowed,notFound:student not found,invalid:invalid data"),
  rcAdmin: t("🧾 Yangi chek\n👤 {student}\n💵 {amount} {cur}\n📆 {month} · sana {date}\n📤 Yubordi: {by}\n💰 Qarz: {debt} {cur}{note}", "🧾 Новый чек\n👤 {student}\n💵 {amount} {cur}\n📆 {month} · дата {date}\n📤 Отправил(а): {by}\n💰 Долг: {debt} {cur}{note}", "🧾 New receipt\n👤 {student}\n💵 {amount} {cur}\n📆 {month} · date {date}\n📤 Sent by: {by}\n💰 Debt: {debt} {cur}{note}"),
  rcOk: t("✅ Tasdiqlash", "✅ Подтвердить", "✅ Approve"),
  rcNo: t("❌ Rad etish", "❌ Отклонить", "❌ Reject"),
  rcApproved: t("✅ Tasdiqlandi. Toʻlov yozildi, kvitansiya № {no}.", "✅ Подтверждено. Платёж записан, квитанция № {no}.", "✅ Approved. Payment recorded, receipt no. {no}."),
  rcRejected: t("❌ Rad etildi.", "❌ Отклонено.", "❌ Rejected."),
  rcAlready: t("ℹ️ Bu chek allaqachon koʻrib chiqilgan.", "ℹ️ Этот чек уже рассмотрен.", "ℹ️ This receipt was already decided."),
  rcReason: t("✍️ Rad etish sababini yozing (3–300 belgi).", "✍️ Напишите причину отказа (3–300 символов).", "✍️ Type the reason for rejecting (3–300 characters)."),
  rcBadReason: t("❌ Sabab juda qisqa yoki uzun. Qayta yozing.", "❌ Причина слишком короткая или длинная. Напишите ещё раз.", "❌ The reason is too short or too long. Please type it again."),
  rcErr: t("❌ Amal bajarilmadi ({why}).", "❌ Не удалось выполнить ({why}).", "❌ The action failed ({why})."),
  adminOnly: t("Bu amal faqat administrator uchun.", "Это действие только для администратора.", "This action is for the administrator only."),

  // ---- settings, language, password
  prefsTitle: t("🔔 Telegramga qaysi xabarlar kelsin? Bosib yoqing/oʻchiring (saytdagi sozlama bilan bir xil).", "🔔 Какие сообщения присылать в Telegram? Нажмите, чтобы включить/выключить (так же, как на сайте).", "🔔 Which messages should come to Telegram? Tap to switch on/off (same as on the website)."),
  prefsQuiet: t("🌙 Jim vaqt: {s}–{e} (markaz sozlamasi, shu vaqtda xabarlar ertalabgacha kutadi).", "🌙 Тихие часы: {s}–{e} (настройка центра, сообщения ждут до утра).", "🌙 Quiet hours: {s}–{e} (a center setting; messages wait until morning)."),
  prefsNoQuiet: t("🌙 Jim vaqt oʻchirilgan.", "🌙 Тихие часы отключены.", "🌙 Quiet hours are off."),
  prefOn: t("✅", "✅", "✅"),
  prefOff: t("🔕", "🔕", "🔕"),
  chooseLang: t("🌐 Tilni tanlang:", "🌐 Выберите язык:", "🌐 Choose a language:"),
  forgotAsk: t("🔑 Parolni tiklash uchun telefon raqamingizni tugma orqali ulashing.", "🔑 Для сброса пароля поделитесь номером телефона кнопкой.", "🔑 To reset your password, share your phone number with the button."),
  forgotSent: t("🔑 Tiklash kodi yuborildi. Saytdagi “Parolni unutdingizmi?” sahifasida kodni va yangi parolni kiriting:", "🔑 Код восстановления отправлен. Введите код и новый пароль на странице «Забыли пароль?»:", "🔑 A reset code was sent. Enter the code and a new password on the “Forgot password” page:"),
  forgotFail: t("❌ Kod yuborib boʻlmadi. Birozdan keyin qayta urinib koʻring.", "❌ Не удалось отправить код. Попробуйте позже.", "❌ The code could not be sent. Please try again later."),
} satisfies Record<string, L3>;
export type BtKey = keyof typeof BT;
export const bt = (key: BtKey, lang: BotLang, v?: Vars) => fill(BT[key][lang], v);

/** Every translation of a menu button: tapping one arrives as plain text, which is mapped back to its action key. */
const MENU_KEYS = ["m_schedule", "m_homework", "m_grades", "m_attendance", "m_pay", "m_receipt", "m_news", "p_kids", "p_attendance", "p_homework", "p_grades", "p_pay", "t_today", "t_groups", "t_ungraded", "t_qr", "a_today", "a_debtors", "a_receipts", "a_new", "u_settings", "u_forgot", "u_lang"] as const;
export type MenuKey = (typeof MENU_KEYS)[number];
const BY_TEXT = new Map<string, MenuKey>(MENU_KEYS.flatMap((k) => (["uz", "ru", "en"] as BotLang[]).map((l) => [BT[k][l], k] as const)));
export const menuKeyOf = (text: string): MenuKey | null => BY_TEXT.get(text.trim()) ?? null;

/** The role menu: rows of action keys. Utility buttons are shared. */
export function menuRows(role: string): MenuKey[][] {
  const util: MenuKey[] = ["u_settings", "u_forgot", "u_lang"];
  if (role === "STUDENT") return [["m_schedule", "m_homework"], ["m_grades", "m_attendance"], ["m_pay", "m_receipt"], ["m_news"], util];
  if (role === "PARENT") return [["p_kids", "p_attendance"], ["p_homework", "p_grades"], ["p_pay", "m_receipt"], ["m_news"], util];
  if (role === "TEACHER") return [["t_today", "t_groups"], ["t_ungraded", "t_qr"], util];
  if (role === "ADMIN") return [["a_today", "a_debtors"], ["a_receipts", "a_new"], util];
  return [util];
}
/** Which menu keys a role may run: the single list every request is checked against (no role gets another role's data). */
export const allowedKeys = (role: string): Set<MenuKey> => new Set(menuRows(role).flat());

/** "TODO:Bajarilmagan,..." -> lookup. */
export const pairs = (s: string): Record<string, string> => Object.fromEntries(s.split(",").map((x) => { const i = x.indexOf(":"); return [x.slice(0, i), x.slice(i + 1)]; }));
export const money = (n: number) => n.toLocaleString("en").replace(/,/g, " ");
