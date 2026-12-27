/** Notification types and their translated templates (EN / UZ / RU). Pure: no database. */
export type NotificationType = "CHILD_HOMEWORK_GRADED" | "CHILD_HOMEWORK_RETURNED" | "LESSON_REMINDER" | "PARENT_WEEKLY" | "LEVEL_UP" | "QUIZ_ASSIGNED" | "CHALLENGE_RECEIVED" | "CHALLENGE_RESULT" | "CHALLENGE_EXPIRED" | "CHALLENGE_DECLINED" | "ANNOUNCEMENT" | "PAYROLL_APPROVED" | "PAYROLL_PAID" | "ABSENCE_NOTICE" | "LOW_ATTENDANCE" | "PAYMENT_DUE_SOON" | "PAYMENT_OVERDUE" | "HOMEWORK_ASSIGNED" | "HOMEWORK_GRADED" | "HOMEWORK_RETURNED" | "RECEIPT_REVIEWED" | "RECEIPT_SUBMITTED";
export type Lang = "en" | "uz" | "ru";

type Payload = Record<string, string | number>;
interface Template { title: (p: Payload) => string; body: (p: Payload) => string; href: string | ((p: Payload) => string) }

export const NOTIFICATION_TEMPLATES: Record<NotificationType, Record<Lang, Template>> = {
  LEVEL_UP: {
    en: { title: (p) => `Level ${p.level} reached!`, body: () => "Great work. Keep learning to climb the leaderboard.", href: "/leaderboard" },
    uz: { title: (p) => `${p.level}-darajaga chiqdingiz!`, body: () => "Barakalla! Reytingda yuqoriga koʻtarilish uchun oʻrganishda davom eting.", href: "/leaderboard" },
    ru: { title: (p) => `Вы достигли ${p.level} уровня!`, body: () => "Отличная работа. Продолжайте учиться, чтобы подняться в рейтинге.", href: "/leaderboard" },
  },
  QUIZ_ASSIGNED: {
    en: { title: (p) => `New test: ${p.title}`, body: () => "Your teacher assigned a new test. Open Challenges to take it.", href: "/challenges?tab=tests" },
    uz: { title: (p) => `Yangi test: ${p.title}`, body: () => "Oʻqituvchingiz yangi test berdi. Topshirish uchun Musobaqalar boʻlimini oching.", href: "/challenges?tab=tests" },
    ru: { title: (p) => `Новый тест: ${p.title}`, body: () => "Учитель назначил новый тест. Откройте «Состязания», чтобы пройти его.", href: "/challenges?tab=tests" },
  },
  CHALLENGE_RECEIVED: {
    en: { title: (p) => `${p.name} challenged you to a duel`, body: () => "10 questions, 15 seconds each. You have 24 hours to accept.", href: (p) => `/challenges/duel/${p.id}` },
    uz: { title: (p) => `${p.name} sizni bellashuvga chaqirdi`, body: () => "10 ta savol, har biriga 15 soniya. Qabul qilish uchun 24 soatingiz bor.", href: (p) => `/challenges/duel/${p.id}` },
    ru: { title: (p) => `${p.name} вызывает вас на дуэль`, body: () => "10 вопросов по 15 секунд. На принятие вызова есть 24 часа.", href: (p) => `/challenges/duel/${p.id}` },
  },
  CHALLENGE_RESULT: {
    en: { title: (p) => (p.outcome === "win" ? `You won against ${p.name}!` : p.outcome === "draw" ? `A draw with ${p.name}` : `${p.name} won this duel`), body: (p) => `Score ${p.you} to ${p.them}. +${p.xp} XP.`, href: (p) => `/challenges/duel/${p.id}` },
    uz: { title: (p) => (p.outcome === "win" ? `${p.name} ustidan gʻalaba qozondingiz!` : p.outcome === "draw" ? `${p.name} bilan durang` : `Bu bellashuvda ${p.name} gʻalaba qozondi`), body: (p) => `Hisob ${p.you} : ${p.them}. +${p.xp} XP.`, href: (p) => `/challenges/duel/${p.id}` },
    ru: { title: (p) => (p.outcome === "win" ? `Вы победили ${p.name}!` : p.outcome === "draw" ? `Ничья с ${p.name}` : `В этой дуэли победил ${p.name}`), body: (p) => `Счёт ${p.you}:${p.them}. +${p.xp} XP.`, href: (p) => `/challenges/duel/${p.id}` },
  },
  CHALLENGE_EXPIRED: {
    en: { title: (p) => `Duel with ${p.name} expired`, body: () => "Nobody finished in time, so no XP was given. You can challenge again.", href: "/challenges?tab=duels" },
    uz: { title: (p) => `${p.name} bilan bellashuv muddati tugadi`, body: () => "Hech kim oʻz vaqtida tugatmadi, shuning uchun XP berilmadi. Yana chaqirishingiz mumkin.", href: "/challenges?tab=duels" },
    ru: { title: (p) => `Дуэль с ${p.name} истекла`, body: () => "Никто не успел вовремя, поэтому XP не начислен. Можно бросить вызов снова.", href: "/challenges?tab=duels" },
  },
  ANNOUNCEMENT: {
    en: { title: (p) => `Announcement: ${p.title}`, body: () => "Open Announcements to read it.", href: "/announcements" },
    uz: { title: (p) => `Eʼlon: ${p.title}`, body: () => "Oʻqish uchun Eʼlonlar boʻlimini oching.", href: "/announcements" },
    ru: { title: (p) => `Объявление: ${p.title}`, body: () => "Откройте «Объявления», чтобы прочитать.", href: "/announcements" },
  },
  PAYROLL_APPROVED: {
    en: { title: (p) => `Your pay for ${p.month} was approved`, body: () => "Open My payroll to see the breakdown.", href: "/my-payroll" },
    uz: { title: (p) => `${p.month} uchun maoshingiz tasdiqlandi`, body: () => "Tafsilotlarni koʻrish uchun “Mening maoshim” boʻlimini oching.", href: "/my-payroll" },
    ru: { title: (p) => `Ваша зарплата за ${p.month} утверждена`, body: () => "Откройте «Моя зарплата», чтобы увидеть расчёт.", href: "/my-payroll" },
  },
  PAYROLL_PAID: {
    en: { title: (p) => `Your pay for ${p.month} was paid`, body: () => "Open My payroll for the payslip.", href: "/my-payroll" },
    uz: { title: (p) => `${p.month} uchun maoshingiz toʻlandi`, body: () => "Maosh varaqasi uchun “Mening maoshim” boʻlimini oching.", href: "/my-payroll" },
    ru: { title: (p) => `Ваша зарплата за ${p.month} выплачена`, body: () => "Расчётный листок — в разделе «Моя зарплата».", href: "/my-payroll" },
  },
  CHALLENGE_DECLINED: {
    en: { title: (p) => `${p.name} declined your duel`, body: () => "Try another classmate.", href: "/challenges?tab=duels" },
    uz: { title: (p) => `${p.name} bellashuvingizni rad etdi`, body: () => "Boshqa sinfdoshni sinab koʻring.", href: "/challenges?tab=duels" },
    ru: { title: (p) => `${p.name} отклонил вашу дуэль`, body: () => "Попробуйте другого одноклассника.", href: "/challenges?tab=duels" },
  },
  ABSENCE_NOTICE: {
    en: { title: (p) => (p.self ? "You were absent from a lesson" : `${p.student} was absent from a lesson`), body: (p) => `${p.group}, ${p.date}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=attendance` : "/attendance") },
    uz: { title: (p) => (p.self ? "Siz darsda qatnashmadingiz" : `${p.student} darsda qatnashmadi`), body: (p) => `${p.group}, ${p.date}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=attendance` : "/attendance") },
    ru: { title: (p) => (p.self ? "Вы отсутствовали на уроке" : `${p.student} отсутствовал(а) на уроке`), body: (p) => `${p.group}, ${p.date}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=attendance` : "/attendance") },
  },
  LOW_ATTENDANCE: {
    en: { title: (p) => `Low attendance: ${p.student}`, body: (p) => (p.reason === "streak" ? `${p.run} absences in a row.` : `Attendance is ${p.rate}% over the last ${p.days} days.`), href: "/admin/reports?tab=attendance" },
    uz: { title: (p) => `Davomat past: ${p.student}`, body: (p) => (p.reason === "streak" ? `Ketma-ket ${p.run} marta qatnashmagan.` : `Soʻnggi ${p.days} kunda davomat ${p.rate}%.`), href: "/admin/reports?tab=attendance" },
    ru: { title: (p) => `Низкая посещаемость: ${p.student}`, body: (p) => (p.reason === "streak" ? `Пропусков подряд: ${p.run}.` : `Посещаемость ${p.rate}% за последние ${p.days} дн.`), href: "/admin/reports?tab=attendance" },
  },
  PAYMENT_DUE_SOON: {
    en: { title: (p) => `Payment due soon: ${p.amount} UZS`, body: (p) => `${p.student}, ${p.group}: due ${p.due}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
    uz: { title: (p) => `Toʻlov muddati yaqin: ${p.amount} soʻm`, body: (p) => `${p.student}, ${p.group}: muddat ${p.due}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
    ru: { title: (p) => `Скоро срок оплаты: ${p.amount} сум`, body: (p) => `${p.student}, ${p.group}: срок ${p.due}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
  },
  PAYMENT_OVERDUE: {
    en: { title: (p) => `Payment overdue: ${p.amount} UZS`, body: (p) => `${p.student}, ${p.group}: was due ${p.due}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
    uz: { title: (p) => `Toʻlov muddati oʻtdi: ${p.amount} soʻm`, body: (p) => `${p.student}, ${p.group}: muddat ${p.due} edi.`, href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
    ru: { title: (p) => `Оплата просрочена: ${p.amount} сум`, body: (p) => `${p.student}, ${p.group}: срок был ${p.due}.`, href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
  },
  RECEIPT_REVIEWED: {
    en: { title: (p) => (p.status === "APPROVED" ? `Receipt approved: ${p.amount} UZS` : "Receipt rejected"), body: (p) => (p.status === "APPROVED" ? `${p.student}, ${p.month}. Payment recorded, receipt no. ${p.receiptNo}.` : `${p.student}, ${p.month}. Reason: ${p.reason}`), href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
    uz: { title: (p) => (p.status === "APPROVED" ? `Chek tasdiqlandi: ${p.amount} soʻm` : "Chek rad etildi"), body: (p) => (p.status === "APPROVED" ? `${p.student}, ${p.month}. Toʻlov yozildi, kvitansiya № ${p.receiptNo}.` : `${p.student}, ${p.month}. Sabab: ${p.reason}`), href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
    ru: { title: (p) => (p.status === "APPROVED" ? `Чек подтверждён: ${p.amount} сум` : "Чек отклонён"), body: (p) => (p.status === "APPROVED" ? `${p.student}, ${p.month}. Платёж записан, квитанция № ${p.receiptNo}.` : `${p.student}, ${p.month}. Причина: ${p.reason}`), href: (p) => (p.child ? `/parent/${p.child}?tab=payments` : "/payments") },
  },
  RECEIPT_SUBMITTED: {
    en: { title: (p) => `New receipt: ${p.amount} UZS`, body: (p) => `${p.student}, ${p.month}. Sent by ${p.by}.`, href: "/admin/receipts" },
    uz: { title: (p) => `Yangi chek: ${p.amount} soʻm`, body: (p) => `${p.student}, ${p.month}. Yuborgan: ${p.by}.`, href: "/admin/receipts" },
    ru: { title: (p) => `Новый чек: ${p.amount} сум`, body: (p) => `${p.student}, ${p.month}. Отправил(а): ${p.by}.`, href: "/admin/receipts" },
  },
  HOMEWORK_ASSIGNED: {
    en: { title: (p) => `New homework: ${p.title}`, body: (p) => (p.due ? `${p.group}. Due ${p.due}.` : `${p.group}. No deadline.`), href: (p) => `/homework/${p.id}` },
    uz: { title: (p) => `Yangi uy vazifasi: ${p.title}`, body: (p) => (p.due ? `${p.group}. Muddat: ${p.due}.` : `${p.group}. Muddat belgilanmagan.`), href: (p) => `/homework/${p.id}` },
    ru: { title: (p) => `Новое домашнее задание: ${p.title}`, body: (p) => (p.due ? `${p.group}. Срок: ${p.due}.` : `${p.group}. Без срока.`), href: (p) => `/homework/${p.id}` },
  },
  HOMEWORK_GRADED: {
    en: { title: (p) => `Homework graded: ${p.title}`, body: (p) => `Score ${p.score} / ${p.max}.${p.feedback ? " Your teacher left a comment." : ""}`, href: (p) => `/homework/${p.id}` },
    uz: { title: (p) => `Uy vazifasi baholandi: ${p.title}`, body: (p) => `Ball: ${p.score} / ${p.max}.${p.feedback ? " Oʻqituvchi izoh qoldirdi." : ""}`, href: (p) => `/homework/${p.id}` },
    ru: { title: (p) => `Задание проверено: ${p.title}`, body: (p) => `Оценка: ${p.score} / ${p.max}.${p.feedback ? " Учитель оставил комментарий." : ""}`, href: (p) => `/homework/${p.id}` },
  },
  HOMEWORK_RETURNED: {
    en: { title: (p) => `Homework returned: ${p.title}`, body: () => "Your teacher asked you to improve it and send it again.", href: (p) => `/homework/${p.id}` },
    uz: { title: (p) => `Uy vazifasi qaytarildi: ${p.title}`, body: () => "Oʻqituvchi uni tuzatib, qayta topshirishingizni soʻradi.", href: (p) => `/homework/${p.id}` },
    ru: { title: (p) => `Задание возвращено: ${p.title}`, body: () => "Учитель просит исправить работу и отправить её снова.", href: (p) => `/homework/${p.id}` },
  },
  CHILD_HOMEWORK_GRADED: {
    en: { title: (p) => `${p.student}: homework graded`, body: (p) => `${p.title}. Score ${p.score} / ${p.max}.${p.feedback ? " The teacher left a comment." : ""}`, href: (p) => `/parent/${p.child}/homework/${p.id}` },
    uz: { title: (p) => `${p.student}: uy vazifasi baholandi`, body: (p) => `${p.title}. Ball: ${p.score} / ${p.max}.${p.feedback ? " Oʻqituvchi izoh qoldirdi." : ""}`, href: (p) => `/parent/${p.child}/homework/${p.id}` },
    ru: { title: (p) => `${p.student}: задание проверено`, body: (p) => `${p.title}. Оценка: ${p.score} / ${p.max}.${p.feedback ? " Учитель оставил комментарий." : ""}`, href: (p) => `/parent/${p.child}/homework/${p.id}` },
  },
  CHILD_HOMEWORK_RETURNED: {
    en: { title: (p) => `${p.student}: homework returned`, body: (p) => `${p.title}. The teacher asked to improve it and send it again.`, href: (p) => `/parent/${p.child}/homework/${p.id}` },
    uz: { title: (p) => `${p.student}: uy vazifasi qaytarildi`, body: (p) => `${p.title}. Oʻqituvchi uni tuzatib, qayta topshirishni soʻradi.`, href: (p) => `/parent/${p.child}/homework/${p.id}` },
    ru: { title: (p) => `${p.student}: задание возвращено`, body: (p) => `${p.title}. Учитель просит исправить работу и сдать снова.`, href: (p) => `/parent/${p.child}/homework/${p.id}` },
  },
  LESSON_REMINDER: {
    en: { title: (p) => `${p.student} has a lesson at ${p.time}`, body: (p) => `${p.group}${p.room ? `, room ${p.room}` : ""}. Starts in ${p.minutes} min.`, href: (p) => `/parent/${p.child}?tab=schedule` },
    uz: { title: (p) => `${p.student}ning soat ${p.time} da darsi bor`, body: (p) => `${p.group}${p.room ? `, xona ${p.room}` : ""}. ${p.minutes} daqiqadan keyin boshlanadi.`, href: (p) => `/parent/${p.child}?tab=schedule` },
    ru: { title: (p) => `У ${p.student} урок в ${p.time}`, body: (p) => `${p.group}${p.room ? `, кабинет ${p.room}` : ""}. Начнётся через ${p.minutes} мин.`, href: (p) => `/parent/${p.child}?tab=schedule` },
  },
  PARENT_WEEKLY: {
    en: { title: (p) => `Weekly report: ${p.student}`, body: (p) => `Attendance: ${p.rate} (absent ${p.absent}, late ${p.late}).\nHomework: ${p.hwDone} of ${p.hwTotal} handed in; average ${p.hwAvg}.\nTests: ${p.quizAvg}.\nPayment: ${Number(String(p.owed).replace(/\s/g, "")) > 0 ? `${p.owed} UZS to pay${p.overdue ? " (overdue)" : ""}` : "no debt"}.`, href: (p) => `/parent/${p.child}` },
    uz: { title: (p) => `Haftalik hisobot: ${p.student}`, body: (p) => `Davomat: ${p.rate} (kelmagan ${p.absent}, kechikkan ${p.late}).\nUy vazifasi: ${p.hwTotal} tadan ${p.hwDone} tasi topshirilgan; oʻrtacha ${p.hwAvg}.\nTestlar: ${p.quizAvg}.\nToʻlov: ${Number(String(p.owed).replace(/\s/g, "")) > 0 ? `${p.owed} soʻm toʻlash kerak${p.overdue ? " (muddati oʻtgan)" : ""}` : "qarz yoʻq"}.`, href: (p) => `/parent/${p.child}` },
    ru: { title: (p) => `Недельный отчёт: ${p.student}`, body: (p) => `Посещаемость: ${p.rate} (пропуски ${p.absent}, опоздания ${p.late}).\nДомашние задания: сдано ${p.hwDone} из ${p.hwTotal}; средний балл ${p.hwAvg}.\nТесты: ${p.quizAvg}.\nОплата: ${Number(String(p.owed).replace(/\s/g, "")) > 0 ? `к оплате ${p.owed} сум${p.overdue ? " (просрочено)" : ""}` : "долга нет"}.`, href: (p) => `/parent/${p.child}` },
  },
};

export function safeLang(l: string | null | undefined): Lang { return l === "en" || l === "ru" ? l : "uz"; }
export function parsePayload(raw: string): Payload {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Payload) : {};
  } catch { return {}; }
}
export interface RenderedNotification { title: string; body: string; href: string }
export function renderNotification(type: string, payloadJson: string, lang: string): RenderedNotification {
  const t = (NOTIFICATION_TEMPLATES as Record<string, Record<Lang, Template> | undefined>)[type]?.[safeLang(lang)];
  if (!t) return { title: type, body: "", href: "/notifications" };
  const p = parsePayload(payloadJson);
  return { title: t.title(p), body: t.body(p), href: typeof t.href === "function" ? t.href(p) : t.href };
}

export const NOTIFICATION_TYPES = Object.keys(NOTIFICATION_TEMPLATES) as NotificationType[];

/** Which types a person can switch on or off on "My notifications". */
export function prefTypesFor(role: string): NotificationType[] {
  if (role === "STUDENT") return ["ANNOUNCEMENT", "ABSENCE_NOTICE", "PAYMENT_DUE_SOON", "PAYMENT_OVERDUE", "HOMEWORK_ASSIGNED", "HOMEWORK_GRADED", "HOMEWORK_RETURNED", "RECEIPT_REVIEWED", "QUIZ_ASSIGNED", "CHALLENGE_RECEIVED", "CHALLENGE_RESULT", "LEVEL_UP"];
  if (role === "PARENT") return ["ANNOUNCEMENT", "ABSENCE_NOTICE", "PAYMENT_DUE_SOON", "PAYMENT_OVERDUE", "CHILD_HOMEWORK_GRADED", "CHILD_HOMEWORK_RETURNED", "RECEIPT_REVIEWED", "LESSON_REMINDER", "PARENT_WEEKLY"];
  if (role === "TEACHER") return ["ANNOUNCEMENT", "LOW_ATTENDANCE", "PAYROLL_APPROVED", "PAYROLL_PAID"];
  return ["ANNOUNCEMENT", "LOW_ATTENDANCE", "RECEIPT_SUBMITTED"];
}
