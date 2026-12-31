"use client";

import { motion } from "framer-motion";
import { Bell, FileSpreadsheet, Gamepad2, Images, ReceiptText, NotebookPen, Banknote, PieChart, Receipt, BarChart3, ScrollText, Megaphone, ClipboardList, BookOpen, CalendarCheck, LineChart, MoreHorizontal, CreditCard, HandCoins, Wallet, CalendarDays, ChevronDown, GraduationCap, Home, LogOut, Dumbbell, Presentation, QrCode, Search, Settings, Swords, Trophy, UserRound, Users, UsersRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { logoutAction } from "@/app/actions/auth";
import { Logo } from "@/components/brand/Logo";
import { ClayIcon } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber } from "@/components/ui/motion";
import { useScrollRootProvider } from "@/components/ui/scroll-root";
import { SCROLL_ROOT_ATTR } from "@/lib/scroll";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { NotificationBell } from "./NotificationBell";
import { XpFeedback } from "./XpFeedback";
import { ThemeToggle } from "./ThemeToggle";
import { UserAvatar } from "./UserAvatar";

export interface ShellUser {
  name: string;
  avatarUrl: string | null;
  role: "STUDENT" | "TEACHER" | "ADMIN" | "PARENT";
  level: string; // "A2", "—"
  streak: number;
  points: number;
  /** XP level (students): progress inside the current level, from UserStats */
  xp: { level: number; percent: number; intoLevel: number; levelSize: number; toNext: number; totalXp: number };
  unread: number;
}

type NavItem = { key: string; label: string; Icon: typeof Home; href?: string };

export function DashboardShell({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  const t = useTranslations("dashboard");
  const ta = useTranslations("admin");
  const pathname = usePathname();
  const student = user.role === "STUDENT";
  const parent = user.role === "PARENT";
  const tpar = useTranslations("par.nav");
  const timp = useTranslations("imp");
  const trcp = useTranslations("rcp");
  const tps = useTranslations("ps");
  const tg = useTranslations("games");
  const tm = useTranslations("my");
  const tat = useTranslations("att");
  const tpay = useTranslations("pay.nav");
  const tn = useTranslations("lrn.nav");
  const thw = useTranslations("hw.nav");
  const tacc = useTranslations("acc.nav");
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  const nav: NavItem[] = parent
    ? [
        { key: "home", label: tpar("children"), Icon: Home, href: "/parent" },
        { key: "notifications", label: tpar("notifications"), Icon: Bell, href: "/parent/notifications" },
        { key: "profile", label: t("nav.profile"), Icon: UserRound, href: "/parent/profile" },
      ]
    : student
    ? [
        { key: "home", label: t("nav.home"), Icon: Home, href: "/dashboard" },
        { key: "schedule", label: tm("schedule"), Icon: CalendarDays, href: "/schedule" },
        { key: "scan", label: tat("scan.button"), Icon: QrCode, href: "/scan" },
        { key: "attendance", label: tat("my.nav"), Icon: CalendarCheck, href: "/attendance" },
        { key: "payments", label: tpay("mine"), Icon: CreditCard, href: "/payments" },
        { key: "announcements", label: tn("announcements"), Icon: Megaphone, href: "/announcements" },
        { key: "homework", label: thw("title"), Icon: NotebookPen, href: "/homework" },
        { key: "picture-story", label: tps("title"), Icon: Images, href: "/picture-story" },
        { key: "games", label: tg("title"), Icon: Gamepad2, href: "/games" },
        { key: "learn", label: tn("learn"), Icon: GraduationCap, href: "/learn" },
        { key: "library", label: tn("library"), Icon: BookOpen, href: "/library" },
        { key: "progress", label: tn("progress"), Icon: LineChart, href: "/progress" },
        { key: "practice", label: tn("practice"), Icon: Dumbbell, href: "/practice" },
        { key: "leaderboard", label: t("nav.leaderboard"), Icon: Trophy, href: "/leaderboard" },
        { key: "quizzes", label: tn("challenges"), Icon: Swords, href: "/challenges" },
        { key: "profile", label: t("nav.profile"), Icon: UserRound, href: "/profile" },
      ]
    : [
        { key: "home", label: t("nav.home"), Icon: Home, href: "/admin" },
        ...(user.role === "ADMIN" ? [{ key: "teachers", label: ta("teachers"), Icon: Presentation, href: "/admin/teachers" }] : []),
        { key: "students", label: ta("student"), Icon: Users, href: "/admin/students" },
        ...(user.role === "ADMIN" ? [{ key: "import", label: timp("nav"), Icon: FileSpreadsheet, href: "/admin/import" }] : []),
        { key: "groups", label: ta("groups"), Icon: UsersRound, href: "/admin/groups" },
        { key: "schedule", label: ta("schedule"), Icon: CalendarDays, href: "/admin/schedule" },
        { key: "announcements", label: tn("announcements"), Icon: Megaphone, href: "/admin/announcements" },
        { key: "courses", label: tn("courses"), Icon: GraduationCap, href: "/admin/courses" },
        { key: "materials", label: tn("materials"), Icon: BookOpen, href: "/admin/materials" },
        ...(user.role === "ADMIN" ? [{ key: "picture-story", label: tps("title"), Icon: Images, href: "/admin/picture-story" }] : []),
        { key: "games", label: tg("title"), Icon: Gamepad2, href: "/admin/games" },
        { key: "attendance", label: ta("attendance"), Icon: CalendarCheck, href: "/admin/attendance" },
        { key: "payments", label: tpay("payments"), Icon: Wallet, href: "/admin/payments" },
        { key: "debtors", label: tpay("debtors"), Icon: HandCoins, href: "/admin/debtors" },
        ...(user.role === "ADMIN" ? [{ key: "receipts", label: trcp("nav"), Icon: ReceiptText, href: "/admin/receipts" }] : []),
        ...(user.role === "ADMIN" ? [
          { key: "expenses", label: tacc("expenses"), Icon: Receipt, href: "/admin/expenses" },
          { key: "payroll", label: tacc("payroll"), Icon: Banknote, href: "/admin/payroll" },
          { key: "accounting", label: tacc("accounting"), Icon: PieChart, href: "/admin/accounting" },
        ] : [{ key: "my-payroll", label: tacc("myPayroll"), Icon: Banknote, href: "/admin/my-payroll" }]),
        { key: "homework", label: thw("title"), Icon: NotebookPen, href: "/admin/homework" },
        { key: "quizzes", label: tn("quizzes"), Icon: ClipboardList, href: "/admin/quizzes" },
        { key: "reports", label: tn("reports"), Icon: BarChart3, href: "/admin/reports" },
        { key: "leaderboard", label: t("nav.leaderboard"), Icon: Trophy, href: "/admin/leaderboard" },
        ...(user.role === "ADMIN" ? [{ key: "audit", label: tn("audit"), Icon: ScrollText, href: "/admin/audit" }] : []),
        ...(user.role === "ADMIN" ? [{ key: "settings", label: ta("settings"), Icon: Settings, href: "/admin/settings" }] : []),
        { key: "profile", label: t("nav.profile"), Icon: UserRound, href: "/admin/profile" },
      ];
  const { ref: scrollRef, el: scroller, Provider } = useScrollRootProvider();
  // The window never scrolls here, so a new page must start at the top of the inner container itself.
  useEffect(() => { scroller?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }); }, [pathname, scroller]);
  const isActive = (href?: string) => !!href && (pathname === href || (href !== "/admin" && pathname.startsWith(href + "/")));

  return (
    <div data-app-shell className="mx-auto flex h-dvh max-w-[1500px] gap-5 px-3 pt-3 sm:px-5 sm:pt-5">
      <aside className="mb-5 hidden h-[calc(100%-1.25rem)] w-64 shrink-0 flex-col rounded-tile bg-surface p-5 shadow-soft lg:flex">
        <Link href={student ? "/dashboard" : parent ? "/parent" : "/admin"} className="shrink-0"><Logo /></Link>
        <nav className="-mx-2 mt-8 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain px-2" aria-label="Main">
          {nav.map(({ key, label, Icon, href }) => {
            const active = isActive(href);
            const body = (
              <>
                {active && <motion.span layoutId="pill" className="absolute inset-0 rounded-2xl bg-gradient-to-b from-[#2fb0d6] to-primary shadow-clay" />}
                <Icon className="relative h-5 w-5 shrink-0" />
                {href ? (
                  <span className="relative">{label}</span>
                ) : (
                  <span className="relative flex flex-col items-start gap-1 py-0.5 leading-tight">
                    {label}
                    <ComingSoon className="!px-2 !py-0 !text-[10px]" />
                  </span>
                )}
              </>
            );
            const cls = cn("relative flex items-center gap-3 rounded-2xl px-4 py-3 font-display font-semibold transition-colors", active ? "text-white" : "text-muted");
            return href ? (
              <Link key={key} href={href} aria-current={active ? "page" : undefined} className={cn(cls, !active && "hover:bg-surface-2 hover:text-ink")}>{body}</Link>
            ) : (
              <div key={key} aria-disabled className={cn(cls, "opacity-80")}>{body}</div>
            );
          })}
        </nav>
      </aside>

      {/* main column scrolls on its own; the horizontal padding leaves room for card shadows */}
      <div ref={scrollRef} {...{ [SCROLL_ROOT_ATTR]: "shell" }} className="app-scroll -mx-3 min-w-0 flex-1 px-3 pb-28 pt-1 sm:-mx-5 sm:px-5 lg:-mx-1 lg:px-1 lg:pb-8">
       <Provider>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-w-0 flex-1 basis-48 items-center gap-3 rounded-2xl bg-surface px-4 py-3 shadow-soft focus-within:ring-4 focus-within:ring-primary/30 sm:max-w-md">
            <Search className="h-5 w-5 shrink-0 text-muted" aria-hidden />
            <input placeholder={t("search")} className="w-full min-w-0 bg-transparent outline-none placeholder:text-muted" />
          </label>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {student && <Pill kind="flame" value={user.streak} label={t("streak")} />}
            {student && <Pill kind="trophy" value={user.xp.totalXp} label="XP" />}
            {student ? <LevelBadge xp={user.xp} /> : (
              <span className="hidden rounded-2xl bg-surface px-3 py-2 font-display text-sm font-semibold shadow-soft sm:block">{parent ? tpar("role") : ta("title")}</span>
            )}
            <NotificationBell initialUnread={user.unread} role={user.role} />
            <LocaleSwitcher />
            <ThemeToggle />
            <UserMenu user={user} />
          </div>
        </div>
        <motion.div key={pathname} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }} className="mt-5">{children}</motion.div>
       </Provider>
      </div>

      {/* mobile tab bar: a few primary tabs + "More" (a sheet with everything else); students get a raised Scan button in the middle */}
      <nav aria-label="Main" className="fixed inset-x-3 bottom-3 z-40 flex items-end justify-around rounded-3xl p-2 shadow-lift glass lg:hidden">
        {(() => {
          const all = nav.filter((n) => n.href);
          const primaryKeys = student ? ["home", "homework", "learn"] : parent ? ["home", "notifications", "profile"] : ["home", "students", "groups", "payments"];
          const primary = primaryKeys.map((k) => all.find((n) => n.key === k)).filter(Boolean) as NavItem[];
          const render = ({ key, label, Icon, href }: NavItem) => (
            <Link key={key} href={href!} aria-current={isActive(href) ? "page" : undefined}
              className={cn("flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-2xl px-0.5 py-2 text-[11px] font-semibold", isActive(href) ? "bg-primary text-white shadow-clay" : "text-muted")}>
              <Icon className="h-5 w-5" /><span className={cn("max-w-full truncate", !isActive(href) && "sr-only min-[480px]:not-sr-only")}>{label}</span>
            </Link>
          );
          const moreActive = !primary.some((n) => isActive(n.href)) && all.some((n) => isActive(n.href));
          const moreBtn = (
            <button key="more" type="button" onClick={() => setMore((o) => !o)} aria-expanded={more} aria-haspopup="dialog" data-testid="more-btn"
              className={cn("flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-2xl px-0.5 py-2 text-[11px] font-semibold", moreActive || more ? "bg-primary text-white shadow-clay" : "text-muted")}>
              <MoreHorizontal className="h-5 w-5" /><span className={cn("max-w-full truncate", !(moreActive || more) && "sr-only min-[480px]:not-sr-only")}>{tn("more")}</span>
            </button>
          );
          if (parent) return <>{primary.map(render)}</>; // three tabs, nothing to put under "More"
          if (!student) return <>{primary.map(render)}{moreBtn}</>;
          return (
            <>
              {primary.slice(0, 2).map(render)}
              <Link href="/scan" aria-label={tat("scan.button")} data-testid="scan-fab" className="relative -mt-8 flex shrink-0 flex-col items-center gap-0.5 px-1">
                <span className="grid h-16 w-16 place-items-center rounded-full bg-gradient-to-b from-[#ffe08f] to-sun text-deep shadow-[0_8px_0_#d9a93f,0_16px_24px_-6px_rgb(217_169_63/0.6)] ring-4 ring-bg transition-transform active:translate-y-1"><QrCode className="h-8 w-8" strokeWidth={2.4} /></span>
                <span className="text-[11px] font-bold text-ink">{tat("scan.button")}</span>
              </Link>
              {primary.slice(2).map(render)}{moreBtn}
            </>
          );
        })()}
      </nav>
      {student && <XpFeedback />}
      {more && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={tn("more")} data-testid="more-sheet" onKeyDown={(e) => e.key === "Escape" && setMore(false)}>
          <button type="button" aria-label="Close" className="absolute inset-0 bg-deep/45 backdrop-blur-sm" onClick={() => setMore(false)} />
          <motion.ul initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 340, damping: 30 }} className="absolute inset-x-3 bottom-24 grid grid-cols-3 gap-2 rounded-3xl bg-surface p-3 shadow-lift sm:grid-cols-4">
            {nav.filter((n) => n.href).map(({ key, label, Icon, href }) => (
              <li key={key}><Link href={href!} onClick={() => setMore(false)} aria-current={isActive(href) ? "page" : undefined} className={cn("flex flex-col items-center gap-1 rounded-2xl px-1 py-3 text-center text-xs font-semibold", isActive(href) ? "bg-primary text-white shadow-clay" : "bg-surface-2 text-ink")}><Icon className="h-5 w-5" /><span className="max-w-full break-words">{label}</span></Link></li>
            ))}
          </motion.ul>
        </div>
      )}
    </div>
  );
}

function Pill({ kind, value, label }: { kind: "flame" | "trophy"; value: number; label: string }) {
  return (
    <span className="flex items-center gap-2 rounded-2xl bg-surface py-1.5 pl-1.5 pr-3.5 shadow-soft" title={label} aria-label={`${value} ${label}`}>
      <span className={kind === "flame" ? "animate-flame" : ""}><ClayIcon kind={kind} size={32} /></span>
      <AnimatedNumber value={value} className="font-display text-lg font-bold" />
    </span>
  );
}

/** "Level N" with a thin XP progress bar (top bar and user menu). */
function LevelBadge({ xp, wide = false }: { xp: ShellUser["xp"]; wide?: boolean }) {
  const t = useTranslations("xp");
  return (
    <span className={cn("rounded-2xl bg-surface px-3 py-1.5 shadow-soft", wide ? "block" : "hidden sm:block")} data-testid="level-badge" title={t("toNext", { n: xp.toNext, next: xp.level + 1 })}>
      <span className="flex items-baseline justify-between gap-3 font-display text-sm font-semibold"><span data-testid="level-label">{t("level")} {xp.level}</span><span className="text-xs text-muted">{xp.intoLevel}/{xp.levelSize}</span></span>
      <span className="mt-1 block h-1.5 w-24 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={xp.percent} aria-valuemin={0} aria-valuemax={100} aria-label={t("progress")}>
        <span className="block h-full rounded-full bg-gradient-to-r from-[#06D7A0] to-primary transition-[width] duration-700" style={{ width: `${Math.max(xp.percent, 3)}%` }} data-testid="level-bar" />
      </span>
    </span>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const t = useTranslations();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const profileHref = user.role === "STUDENT" ? "/profile" : user.role === "PARENT" ? "/parent/profile" : "/admin/profile";

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} className="flex items-center gap-2 rounded-2xl bg-surface py-1.5 pl-1.5 pr-3 shadow-soft hover:shadow-lift">
        <UserAvatar name={user.name} url={user.avatarUrl} size={34} />
        <span className="hidden max-w-32 truncate font-display font-semibold sm:block">{user.name.split(" ")[0]}</span>
        <ChevronDown className={cn("h-4 w-4 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <motion.div role="menu" initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-3xl bg-surface p-3 shadow-lift ring-1 ring-line">
          <div className="flex items-center gap-3 p-2">
            <UserAvatar name={user.name} url={user.avatarUrl} size={46} />
            <div className="min-w-0">
              <p className="truncate font-display font-semibold">{user.name}</p>
              <p className="text-sm text-muted">{t(`profile.roles.${user.role}`)}{user.role === "STUDENT" && ` · ${t("xp.level")} ${user.xp.level}`}</p>
            </div>
          </div>
          {user.role === "STUDENT" && <div className="mb-1 px-1"><LevelBadge xp={user.xp} wide /></div>}
          <Link role="menuitem" href={profileHref} onClick={() => setOpen(false)} className="mt-1 flex items-center gap-3 rounded-2xl px-3 py-2.5 font-display font-semibold hover:bg-surface-2">
            <UserRound className="h-5 w-5 text-primary" /> {t("userMenu.profile")}
          </Link>
          <form action={logoutAction.bind(null, locale)}>
            <button role="menuitem" type="submit" className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-display font-semibold text-pink hover:bg-pink/10">
              <LogOut className="h-5 w-5" /> {t("common.logout")}
            </button>
          </form>
        </motion.div>
      )}
    </div>
  );
}
