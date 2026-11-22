import { CalendarClock, Clock, CreditCard, Library, Mail, MapPin, Phone, QrCode, ScanFace, Send, Trophy } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { AnimatedHeadline } from "@/components/effects/AnimatedHeadline";
import { Mascot } from "@/components/brand/Mascot";
import { LandingShell } from "@/components/landing/LandingShell";
import { Button } from "@/components/ui/Button";
import { ClayIcon, type ClayKind } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber, Blob, Floaty, Item, Stagger, TiltCard } from "@/components/ui/motion";
import { getCenterProfile } from "@/lib/center-profile";
import { mapUrl } from "@/lib/center-core";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

const skills: { key: "reading" | "listening" | "speaking" | "writing"; tint: string }[] = [
  { key: "reading", tint: "from-pink/15" },
  { key: "listening", tint: "from-coral/20" },
  { key: "speaking", tint: "from-sun/30" },
  { key: "writing", tint: "from-mint/20" },
];

const features = [
  { key: "qr", Icon: QrCode, soon: false },
  { key: "payments", Icon: CreditCard, soon: false },
  { key: "library", Icon: Library, soon: false },
  { key: "leaderboard", Icon: Trophy, soon: false },
  { key: "faceId", Icon: ScanFace, soon: true },
] as const;

/** Readable content width; section backgrounds and blobs sit outside it so they run edge to edge. */
const wrap = "relative mx-auto w-full max-w-[1180px] px-4 sm:px-6";

const steps = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"] as const;

export default function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("landing");
  const lang = useLocale() as "en" | "uz" | "ru";
  const center = use(getCenterProfile()); // editable in Settings -> Center; brand.ts is only the fallback

  return (
    <LandingShell>
      <main>
        {/* HERO */}
        <section id="home" className="relative isolate overflow-x-clip">
          <Blob className="-left-24 top-16 h-80 w-80 md:h-[26rem] md:w-[26rem]" color="rgb(var(--sun))" />
          <Blob className="-right-28 top-72 h-64 w-64 sm:top-24 sm:h-96 sm:w-96 md:h-[30rem] md:w-[30rem]" color="rgb(var(--primary))" delay={3} />
          <Blob className="bottom-0 left-1/3 h-64 w-64" color="rgb(var(--mint))" delay={6} />
          <div className={cn(wrap, "grid items-center gap-10 pb-16 pt-32 md:grid-cols-[1.15fr_1fr] md:pb-24 md:pt-40")}>
          <Stagger gap={0.12} className="relative">
            <Item>
              <AnimatedHeadline text={t("hero.title")} className="text-balance text-5xl font-bold leading-[1.05] sm:text-6xl lg:text-7xl" />
            </Item>
            <Item>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">{t("hero.subtitle")}</p>
            </Item>
            <Item className="mt-8 flex flex-wrap gap-3">
              <Link href="/register">
                <Button variant="primary">{t("hero.cta")}</Button>
              </Link>
              <a href="#skills">
                <Button variant="ghost">{t("hero.ctaSecondary")}</Button>
              </a>
            </Item>
            <Item className="mt-10 flex flex-wrap gap-4">
              {[
                [300, t("hero.seats")],
                [4, t("hero.skillsCount")],
                [3, t("hero.languages")],
              ].map(([n, label]) => (
                <div key={label as string} className="rounded-2xl px-5 py-3 shadow-soft glass">
                  <AnimatedNumber value={n as number} className="font-display text-3xl font-bold text-primary" />
                  <p className="text-sm text-muted">{label}</p>
                </div>
              ))}
            </Item>
          </Stagger>

          <div className="relative mx-auto grid aspect-square w-full max-w-md place-items-center">
            <div className="absolute inset-6 rounded-[44%] bg-gradient-to-br from-primary/25 via-mint/20 to-sun/30" />
            <Floaty className="relative">
              <Mascot size={300} />
            </Floaty>
            <Floaty className="absolute left-0 top-6" delay={1}><ClayIcon kind="reading" size={72} /></Floaty>
            <Floaty className="absolute right-0 top-14" delay={2}><ClayIcon kind="speaking" size={64} /></Floaty>
            <Floaty className="absolute bottom-10 left-2" delay={3}><ClayIcon kind="flame" size={60} /></Floaty>
            <Floaty className="absolute bottom-4 right-6" delay={0.5}><ClayIcon kind="trophy" size={68} /></Floaty>
          </div>
          </div>
        </section>

        {/* SKILLS */}
        <section id="skills" className="relative isolate scroll-mt-4 overflow-x-clip py-16">
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-transparent via-surface/60 to-transparent" />
          <Blob className="-right-28 top-1/3 h-72 w-72" color="rgb(var(--pink))" delay={2} />
          <div className={wrap}>
          <SectionTitle title={t("skills.title")} subtitle={t("skills.subtitle")} />
          <Stagger className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {skills.map(({ key, tint }) => (
              <Item key={key}>
                <TiltCard className={cn("card h-full bg-gradient-to-b to-surface p-6", tint)}>
                  <ClayIcon kind={key} size={76} />
                  <h3 className="mt-5 text-2xl font-semibold">{t(`skills.${key}.name`)}</h3>
                  <p className="mt-1.5 text-muted">{t(`skills.${key}.text`)}</p>
                </TiltCard>
              </Item>
            ))}
          </Stagger>
          </div>
        </section>

        {/* FEATURES */}
        <section id="features" className="relative isolate scroll-mt-4 overflow-x-clip py-16">
          <Blob className="-left-32 top-10 h-80 w-80" color="rgb(var(--mint))" delay={1} />
          <Blob className="-right-24 bottom-0 h-72 w-72" color="rgb(var(--sun))" delay={4} />
          <div className={wrap}>
          <SectionTitle title={t("features.title")} subtitle={t("features.subtitle")} />
          <Stagger className="mt-10 grid gap-5 md:grid-cols-6">
            {features.map(({ key, Icon, soon }, i) => (
              <Item key={key} className={i < 2 ? "md:col-span-3" : "md:col-span-2"}>
                <TiltCard className={cn("card relative h-full p-7", soon && "border-2 border-dashed border-sun/70")}>
                  <div className="flex items-start justify-between">
                    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
                      <Icon className="h-7 w-7" />
                    </span>
                    {soon && <ComingSoon />}
                  </div>
                  <h3 className="mt-5 text-xl font-semibold">{t(`features.${key}.name`)}</h3>
                  <p className="mt-1.5 text-muted">{t(`features.${key}.text`)}</p>
                </TiltCard>
              </Item>
            ))}
          </Stagger>
          </div>
        </section>

        {/* ROADMAP */}
        <section id="roadmap" className="relative isolate scroll-mt-4 overflow-x-clip py-16">
          <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-transparent via-primary/[0.07] to-transparent" />
          <Blob className="-right-32 top-0 h-72 w-72" color="rgb(var(--primary))" delay={2} />
          <div className={wrap}>
          <SectionTitle title={t("roadmap.title")} subtitle={t("roadmap.subtitle")} />
          <Stagger gap={0.06} className="mt-10 grid gap-3 md:grid-cols-3">
            {steps.map((s, i) => {
              const state = i === 0 ? "done" : i === 1 ? "next" : "later";
              return (
                <Item key={s}>
                  <div className="card flex items-center gap-4 p-4">
                    <span
                      className={cn(
                        "grid h-11 w-11 shrink-0 place-items-center rounded-2xl font-display text-lg font-bold",
                        state === "done" && "bg-mint text-deep shadow-clay",
                        state === "next" && "bg-sun text-deep shadow-clay",
                        state === "later" && "bg-line/70 text-muted",
                      )}
                    >
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-display font-semibold leading-snug">{t(`roadmap.steps.${s}`)}</p>
                      <p className="text-sm text-muted">{t(`roadmap.${state}`)}</p>
                    </div>
                  </div>
                </Item>
              );
            })}
          </Stagger>
          </div>
        </section>

        {/* CONTACT: full-bleed band */}
        <section id="contact" className="relative isolate mt-8 scroll-mt-0 overflow-x-clip bg-gradient-to-br from-deep to-primary py-20 text-white">
          <Blob className="-right-20 -top-16 h-80 w-80" color="rgb(var(--sun))" />
          <Blob className="-bottom-24 -left-20 h-72 w-72" color="rgb(var(--mint))" delay={3} />
          <Stagger className={wrap}>
            <Item>
              <h2 className="text-4xl font-bold">{t("contact.title")}</h2>
              <p className="mt-2 max-w-lg text-white/80">{t("contact.subtitle")}</p>
              {center.about[lang] && <p className="mt-4 max-w-2xl whitespace-pre-line text-white/90" data-testid="landing-about">{center.about[lang]}</p>}
            </Item>
            <Item className="mt-8 grid gap-4 sm:grid-cols-2">
              {[
                ...center.phones.map((ph) => [Phone, t("contact.phone"), ph, `tel:${ph.replace(/[^\d+]/g, "")}`]),
                [Mail, t("contact.email"), center.email, `mailto:${center.email}`],
                ...(center.telegram ? [[Send, t("contact.telegram"), center.telegram.replace(/^https?:\/\//, ""), center.telegram]] : []),
                ...(center.instagram ? [[Send, "Instagram", center.instagram.replace(/^https?:\/\//, ""), center.instagram]] : []),
                ...(center.youtube ? [[Send, "YouTube", center.youtube.replace(/^https?:\/\//, ""), center.youtube]] : []),
                ...(center.facebook ? [[Send, "Facebook", center.facebook.replace(/^https?:\/\//, ""), center.facebook]] : []),
                [MapPin, t("contact.address"), center.address[lang], mapUrl(center) || undefined],
                ...(center.workingHours ? [[Clock, t("contact.hours"), center.workingHours, undefined]] : []),
              ].map(([Icon, label, value, href]) => {
                const I = Icon as typeof Phone;
                const body = (
                  <div className="flex items-center gap-4 rounded-2xl bg-white/10 p-4 backdrop-blur transition-colors hover:bg-white/20">
                    <I className="h-6 w-6 shrink-0 text-sun" />
                    <div>
                      <p className="text-sm text-white/70">{label as string}</p>
                      <p className="font-display font-semibold">{value as string}</p>
                    </div>
                  </div>
                );
                return href ? <a key={label as string} href={href as string}>{body}</a> : <div key={label as string}>{body}</div>;
              })}
            </Item>
          </Stagger>
        </section>
      </main>
      <footer className="bg-deep py-10 text-center text-sm text-white/70">
        <CalendarClock className="mx-auto mb-2 h-4 w-4" aria-hidden />
        © {new Date().getFullYear()} {center.name} · {center.domain}
      </footer>
    </LandingShell>
  );
}

function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <Stagger gap={0.1} className="max-w-2xl">
      <Item><h2 className="text-balance text-4xl font-bold sm:text-5xl">{title}</h2></Item>
      <Item><p className="mt-3 text-lg text-muted">{subtitle}</p></Item>
    </Stagger>
  );
}
