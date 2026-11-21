import { Logo } from "@/components/brand/Logo";
import { Mascot, type Mood } from "@/components/brand/Mascot";
import { LocaleSwitcher } from "@/components/layout/LocaleSwitcher";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Blob, Floaty } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";

/** Split layout from ref6: form on one side, mascot with sky and clouds on the other. */
export function AuthShell({ children, caption, mood = "happy" }: { children: React.ReactNode; caption: string; mood?: Mood }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_1fr]">
      <section className="relative flex flex-col px-5 py-5 sm:px-12">
        <div className="flex items-center justify-between gap-2">
          <Link href="/"><Logo /></Link>
          <div className="flex gap-2"><LocaleSwitcher /><ThemeToggle /></div>
        </div>
        <div className="m-auto w-full max-w-md py-8">{children}</div>
      </section>
      <aside className="relative hidden overflow-hidden bg-gradient-to-b from-[#7fd3ee] via-[#bfe9f6] to-[#e6f7fc] dark:from-[#052b3a] dark:via-[#0a4a60] dark:to-[#0b6a86] lg:grid lg:place-items-center">
        <Cloud className="left-[8%] top-[12%] w-44" />
        <Cloud className="right-[6%] top-[28%] w-56 opacity-80" delay={2} />
        <Cloud className="bottom-[14%] left-[14%] w-48 opacity-70" delay={4} />
        <Blob className="-right-16 bottom-20 h-80 w-80" color="rgb(var(--sun))" delay={4} />
        <div className="relative text-center">
          <Floaty><Mascot size={340} mood={mood} /></Floaty>
          <p className="mx-auto mt-6 max-w-sm font-display text-3xl font-semibold text-deep dark:text-white">{caption}</p>
        </div>
      </aside>
    </main>
  );
}

function Cloud({ className, delay = 0 }: { className?: string; delay?: number }) {
  return (
    <Floaty className={`absolute ${className}`} delay={delay}>
      <svg viewBox="0 0 200 90" className="w-full fill-white/90 dark:fill-white/15" aria-hidden>
        <path d="M40 80a30 30 0 0 1 2-60 40 40 0 0 1 76-8 34 34 0 0 1 48 28 26 26 0 0 1-6 40Z" />
      </svg>
    </Floaty>
  );
}
