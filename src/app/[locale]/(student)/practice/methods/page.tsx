import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { ClayIcon, type ClayKind } from "@/components/ui/ClayIcon";
import { Item, Stagger, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/session";

const METHODS: { key: string; kind: ClayKind; href: string }[] = [
  { key: "spaced", kind: "vocab", href: "/practice/flashcards" },
  { key: "recall", kind: "grammar", href: "/practice/drills" },
  { key: "shadowing", kind: "speaking", href: "/library?type=AUDIO" },
  { key: "pomodoro", kind: "gem", href: "/practice/focus" },
  { key: "chunks", kind: "writing", href: "/learn" },
  { key: "mnemonics", kind: "flame", href: "/practice/flashcards" },
  { key: "input", kind: "listening", href: "/library" },
  { key: "aloud", kind: "trophy", href: "/learn" },
];

export default async function MethodsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(["STUDENT"]);
  const t = await getTranslations("practice.methods");
  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/practice" className="text-sm font-semibold text-primary">← {t("backToHub")}</Link>} />
      <Stagger className="grid gap-5 md:grid-cols-2" data-testid="methods">
        {METHODS.map(({ key, kind, href }) => (
          <Item key={key}>
            <TiltCard className="card h-full p-6" >
              <article data-testid={`method-${key}`} className="flex h-full flex-col">
                <div className="flex items-center gap-4"><ClayIcon kind={kind} size={64} /><h2 className="text-xl font-semibold">{t(`${key}.title`)}</h2></div>
                <p className="mt-3 text-muted">{t(`${key}.intro`)}</p>
                <ol className="mt-4 flex-1 space-y-2">{(["s1", "s2", "s3"] as const).map((s, i) => <li key={s} className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/10 font-display text-sm font-bold text-primary">{i + 1}</span><span>{t(`${key}.${s}`)}</span></li>)}</ol>
                <Link href={href as never} className="mt-5 inline-flex w-fit items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 font-display font-semibold text-white shadow-clay">{t("tryIt")} →</Link>
              </article>
            </TiltCard>
          </Item>
        ))}
      </Stagger>
    </div>
  );
}
