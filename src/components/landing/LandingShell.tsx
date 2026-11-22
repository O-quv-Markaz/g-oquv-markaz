"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUp, Mail, MapPin, Phone, Send, UserPlus, LogIn, Home, Sparkles, BookOpenText, LayoutGrid, Route, MessageCircle, Newspaper, GraduationCap, Images, Tag, Heart, Users, ClipboardCheck, PenLine } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/Logo";
import { LocaleSwitcher } from "@/components/layout/LocaleSwitcher";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Burger } from "@/components/ui/Burger";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { useScrollRootProvider } from "@/components/ui/scroll-root";
import { useBrand } from "@/components/brand/BrandProvider";
import { mapUrl } from "@/lib/center-core";
import { Link, usePathname } from "@/i18n/navigation";
import { SCROLL_ROOT_ATTR } from "@/lib/scroll";
import { cn } from "@/lib/utils";

const SECTIONS = ["home", "skills", "features", "roadmap", "contact"] as const;
type SectionId = (typeof SECTIONS)[number];
const SECTION_ICON: Record<SectionId, typeof Home> = { home: Home, skills: BookOpenText, features: LayoutGrid, roadmap: Route, contact: MessageCircle };
const SOON = [
  ["news", Newspaper], ["teachers", Users], ["gallery", Images], ["courses", Tag],
  ["stories", GraduationCap], ["parents", Heart], ["placement", ClipboardCheck], ["blog", PenLine],
] as const;
const SIDEBAR_ID = "landing-sidebar";
const FOCUSABLE = 'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * App-shell for the public landing page: the header floats above one inner scroll container, and the burger opens a
 * left sidebar (its own scroll container). While it is open the page behind is blurred, dimmed, inert and scroll-locked.
 */
export function LandingShell({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const reduce = useReducedMotion();
  const pathname = usePathname();
  const { ref: scrollRef, el: scroller, Provider } = useScrollRootProvider();
  const burgerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const wasOpen = useRef(false);
  const [active, setActive] = useState<SectionId>("home");
  const [showTop, setShowTop] = useState(false);

  // Focus returns to the burger once the sidebar has closed.
  useEffect(() => {
    if (wasOpen.current && !open) burgerRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  // Scroll-spy: the section crossing the middle of the scroll container is the active one.
  useEffect(() => {
    if (!scroller) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id as SectionId);
      },
      { root: scroller, rootMargin: "-45% 0px -50% 0px", threshold: 0 },
    );
    for (const id of SECTIONS) { const el = document.getElementById(id); if (el) io.observe(el); }
    return () => io.disconnect();
  }, [scroller]);

  // "Back to top" button + remembering the scroll position (the window is not what scrolls here).
  useEffect(() => {
    if (!scroller) return;
    const key = `landing-scroll:${pathname}`;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setShowTop(scroller.scrollTop > 700);
        try { sessionStorage.setItem(key, String(scroller.scrollTop)); } catch { /* storage unavailable */ }
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    // Initial position: a #hash wins, otherwise restore where the visitor was.
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const target = hash ? document.getElementById(hash) : null;
    if (target) target.scrollIntoView({ behavior: "instant" as ScrollBehavior, block: "start" });
    else {
      try { const saved = Number(sessionStorage.getItem(key)); if (saved > 0) scroller.scrollTo({ top: saved, behavior: "instant" as ScrollBehavior }); } catch { /* ignore */ }
    }
    onScroll();
    return () => { scroller.removeEventListener("scroll", onScroll); cancelAnimationFrame(raf); };
  }, [scroller, pathname]);

  // Esc closes.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setOpen(false); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const goTo = useCallback((id: SectionId) => {
    setOpen(false);
    // let the sidebar start closing (and the scroll lock lift) before scrolling
    window.setTimeout(() => {
      const behavior: ScrollBehavior = reduce ? "instant" as ScrollBehavior : "smooth";
      if (id === "home") scroller?.scrollTo({ top: 0, behavior });
      else document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
      history.replaceState(null, "", id === "home" ? window.location.pathname : `#${id}`);
    }, 60);
  }, [scroller, reduce]);

  return (
    <div data-app-shell className="relative h-dvh w-full overflow-hidden">
      {/* page layer: inert and blurred while the sidebar is open */}
      <div inert={open} aria-hidden={open || undefined} className="relative h-full">
        <header className="pointer-events-none absolute inset-x-0 top-3 z-30 px-3">
          <div className="pointer-events-auto mx-auto flex w-full max-w-[1180px] items-center justify-between gap-2 rounded-3xl px-3 py-2.5 shadow-soft glass sm:gap-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <Burger ref={burgerRef} open={open} onClick={() => setOpen(true)} label={t("nav.openMenu")} controls={SIDEBAR_ID} />
              <Link href="/" aria-label="Home" onClick={(e) => { e.preventDefault(); goTo("home"); }}><Logo /></Link>
            </div>
            {/* desktop (1024 px and up): the section links sit centered in the header; below that they live only in the sidebar */}
            <nav aria-label={t("nav.explore")} className="hidden min-w-0 flex-1 items-center justify-center gap-0.5 lg:flex xl:gap-1" data-testid="header-nav">
              {(["skills", "features", "roadmap", "contact"] as const).map((id) => (
                <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); goTo(id); }} aria-current={active === id ? "true" : undefined} data-testid={`header-link-${id}`} data-grow
                  className={cn("whitespace-nowrap rounded-xl px-2.5 py-1.5 font-display text-sm font-semibold transition-colors xl:px-3.5 xl:text-[15px]", id === "roadmap" && "hidden xl:inline-flex", active === id ? "bg-primary/10 text-primary" : "text-muted hover:bg-surface-2 hover:text-ink")}>
                  {t(`nav.${id}`)}
                </a>
              ))}
            </nav>
            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden min-[400px]:block"><LocaleSwitcher /></div>
              <ThemeToggle />
              <Link href="/login" className="hidden rounded-2xl bg-primary px-5 py-2.5 font-display font-semibold text-white shadow-clay transition-transform hover:-translate-y-0.5 active:translate-y-0.5 sm:inline-block">
                {t("common.login")}
              </Link>
            </div>
          </div>
        </header>

        <div ref={scrollRef} {...{ [SCROLL_ROOT_ATTR]: "landing" }} className="app-scroll h-full" style={open ? { overflowY: "hidden" } : undefined}>
          <Provider>{children}</Provider>
        </div>

        <AnimatePresence>
          {showTop && !open && (
            <motion.button
              type="button" initial={{ opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.9 }}
              onClick={() => goTo("home")} aria-label={t("nav.backToTop")}
              className="absolute bottom-5 right-4 z-30 grid h-12 w-12 place-items-center rounded-2xl bg-primary text-white shadow-clay sm:right-6"
            >
              <ArrowUp className="h-5 w-5" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {open && <Sidebar key="sidebar" active={active} onGo={goTo} onClose={() => setOpen(false)} reduce={!!reduce} />}
      </AnimatePresence>
    </div>
  );
}

function Sidebar({ active, onGo, onClose, reduce }: { active: SectionId; onGo: (id: SectionId) => void; onClose: () => void; reduce: boolean }) {
  const t = useTranslations();
  const lang = useLocale() as "en" | "uz" | "ru";
  const center = useBrand();
  const panel = useRef<HTMLElement>(null);

  // Focus moves into the sidebar and is trapped there.
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, []);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !panel.current) return;
    const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
    const first = items[0], last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const list = { show: { transition: { staggerChildren: reduce ? 0 : 0.045, delayChildren: reduce ? 0 : 0.12 } }, hidden: {} };
  const item = { hidden: { opacity: 0, x: reduce ? 0 : -22 }, show: { opacity: 1, x: 0, transition: { type: "spring" as const, stiffness: 340, damping: 28 } } };
  const row = "relative flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left font-display font-semibold transition-colors";

  return (
    <>
      <motion.div
        key="overlay" aria-hidden onClick={onClose}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
        className="absolute inset-0 z-40 bg-deep/45 backdrop-blur-md"
      />
      <motion.aside
        ref={panel} id={SIDEBAR_ID} role="dialog" aria-modal="true" aria-label={t("nav.menu")} onKeyDown={trap}
        initial={{ x: "-104%" }} animate={{ x: 0 }} exit={{ x: "-104%" }}
        transition={reduce ? { duration: 0.01 } : { type: "spring", stiffness: 300, damping: 32, mass: 0.9 }}
        className="absolute inset-y-0 left-0 z-50 flex w-[min(88vw,360px)] flex-col rounded-r-tile bg-bg shadow-lift ring-1 ring-line"
      >
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
          <Logo />
          <Burger open onClick={onClose} label={t("nav.closeMenu")} controls={SIDEBAR_ID} />
        </div>

        <motion.div variants={list} initial="hidden" animate="show" className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-3 py-3" data-testid="sidebar-scroll">
          <nav aria-label={t("nav.explore")}>
            <motion.p variants={item} className="px-3.5 pb-1.5 font-display text-xs font-bold uppercase tracking-wider text-muted">{t("nav.explore")}</motion.p>
            <ul className="space-y-1">
              {SECTIONS.map((id) => {
                const Icon = SECTION_ICON[id];
                const on = active === id;
                return (
                  <motion.li key={id} variants={item}>
                    <a
                      href={id === "home" ? "#home" : `#${id}`} aria-current={on ? "true" : undefined} data-testid={`side-${id}`}
                      onClick={(e) => { e.preventDefault(); onGo(id); }}
                      className={cn(row, on ? "bg-primary text-white shadow-clay" : "text-ink hover:bg-surface")}
                    >
                      <Icon className="h-5 w-5 shrink-0" aria-hidden />
                      {t(id === "home" ? "nav.home" : `nav.${id}`)}
                    </a>
                  </motion.li>
                );
              })}
            </ul>
          </nav>

          <div>
            <motion.p variants={item} className="px-3.5 pb-1.5 font-display text-xs font-bold uppercase tracking-wider text-muted">{t("nav.account")}</motion.p>
            <ul className="space-y-1">
              <motion.li variants={item}>
                <Link href="/login" onClick={onClose} className={cn(row, "bg-surface text-ink shadow-soft hover:shadow-lift")}>
                  <LogIn className="h-5 w-5 text-primary" aria-hidden /> {t("common.login")}
                </Link>
              </motion.li>
              <motion.li variants={item}>
                <Link href="/register" onClick={onClose} className={cn(row, "bg-sun text-deep shadow-clay")}>
                  <UserPlus className="h-5 w-5" aria-hidden /> {t("landing.hero.cta")}
                </Link>
              </motion.li>
            </ul>
          </div>

          <div>
            <motion.p variants={item} className="flex items-center gap-1.5 px-3.5 pb-3 font-display text-xs font-bold uppercase tracking-wider text-muted">
              <Sparkles className="h-3.5 w-3.5 text-sun" aria-hidden /> {t("nav.soonGroup")}
            </motion.p>
            <ul className="space-y-3.5 pt-1">
              {SOON.map(([key, Icon]) => (
                <motion.li key={key} variants={item} aria-disabled="true" data-testid={`soon-${key}`} className={cn(row, "cursor-not-allowed border border-dashed border-line/90 text-muted opacity-80")}>
                  <ComingSoon className="absolute -top-2.5 right-3 z-10 !px-2 !py-0 !text-[10px]" />
                  <Icon className="h-5 w-5 shrink-0" aria-hidden />
                  <span className="min-w-0">{t(`nav.soon.${key}`)}</span>
                </motion.li>
              ))}
            </ul>
          </div>

          <motion.div variants={item} className="px-3.5 pb-2">
          <div className="space-y-1.5 text-sm text-muted">
            <p className="font-display font-semibold text-ink">{t("nav.contactTitle")}</p>
            {center.phones.map((ph) => <a key={ph} href={`tel:${ph.replace(/[^\d+]/g, "")}`} className="flex items-center gap-2 hover:text-ink"><Phone className="h-4 w-4 shrink-0 text-primary" aria-hidden />{ph}</a>)}
            <a href={`mailto:${center.email}`} className="flex items-center gap-2 break-all hover:text-ink"><Mail className="h-4 w-4 shrink-0 text-primary" aria-hidden />{center.email}</a>
            {center.telegram && <a href={center.telegram} className="flex items-center gap-2 hover:text-ink"><Send className="h-4 w-4 shrink-0 text-primary" aria-hidden />{center.telegram.replace(/^https?:\/\//, "")}</a>}
            <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />{mapUrl(center) ? <a href={mapUrl(center)} className="hover:text-ink">{center.address[lang]}</a> : center.address[lang]}</p>
          </div>
          </motion.div>
        </motion.div>

        <div className="space-y-3 border-t border-line/70 px-5 pb-5 pt-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="sr-only">{t("nav.language")}</span>
              <LocaleSwitcher />
            </div>
            <ThemeToggle />
          </div>
        </div>
      </motion.aside>
    </>
  );
}
