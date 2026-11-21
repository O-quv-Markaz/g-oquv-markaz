import { cn } from "@/lib/utils";

export type ClayKind = "reading" | "listening" | "speaking" | "writing" | "grammar" | "vocab" | "flame" | "gem" | "trophy";

const palette: Record<ClayKind, [string, string]> = {
  reading: ["#ff7a9c", "#F04770"],
  listening: ["#ffa98c", "#F78C6A"],
  speaking: ["#ffe08f", "#FFD167"],
  writing: ["#3fe6b9", "#06D7A0"],
  grammar: ["#3fb2d6", "#108AB1"],
  vocab: ["#2a7f98", "#073A4B"],
  flame: ["#ffb36b", "#F78C6A"],
  gem: ["#5fd0ea", "#108AB1"],
  trophy: ["#ffe08f", "#FFD167"],
};

const glyphs: Record<ClayKind, React.ReactNode> = {
  reading: <path d="M12 14c5-3 11-3 16 0v18c-5-3-11-3-16 0V14Zm16 0c5-3 11-3 16 0v18c-5-3-11-3-16 0V14Z" />,
  listening: (
    <>
      <path d="M14 30v-4a10 10 0 0 1 20 0v4" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <rect x="11" y="28" width="7" height="10" rx="3.5" />
      <rect x="30" y="28" width="7" height="10" rx="3.5" />
    </>
  ),
  speaking: (
    <>
      <rect x="19" y="10" width="10" height="18" rx="5" />
      <path d="M13 25a11 11 0 0 0 22 0M24 36v4" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </>
  ),
  writing: <path d="m12 36 2-8 17-17 6 6-17 17-8 2Zm22-27 5-3 3 3-3 5-5-5Z" />,
  grammar: <path d="M24 10 36 36h-5l-2-5H19l-2 5h-5L24 10Zm0 10-3 7h6l-3-7Z" />,
  vocab: <path d="M12 12h24a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H25l-7 6v-6h-6a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3Z" />,
  flame: <path d="M25 8c1 7 9 10 9 20a10 10 0 0 1-20 0c0-5 3-7 4-11 2 2 3 4 3 6 3-4 4-9 4-15Z" />,
  gem: <path d="m14 12 20 0 7 10-17 18L7 22l7-10Z" />,
  trophy: <path d="M14 10h20v10a10 10 0 0 1-20 0V10Zm-6 3h6v6a4 4 0 0 1-6-4v-2Zm34 0h-6v6a4 4 0 0 0 6-4v-2ZM21 32h6v5h5v4H16v-4h5v-5Z" />,
};

/** Generic glossy clay tile: any child (lucide icon, text) sits on a soft 3D surface. */
export function ClayTile({
  tone = 0, size = 64, className, children,
}: { tone?: number; size?: number; className?: string; children: React.ReactNode }) {
  const [a, b] = tiles[tone % tiles.length]!;
  return (
    <span
      aria-hidden
      data-grow
      className={cn("relative inline-grid shrink-0 place-items-center rounded-[30%] text-white shadow-clay", className)}
      style={{ width: size, height: size, background: `linear-gradient(160deg, ${a}, ${b})` }}
    >
      <span className="absolute left-[14%] top-[10%] h-[22%] w-[38%] rotate-[-18deg] rounded-full bg-white/45 blur-[2px]" />
      <span className="relative grid place-items-center drop-shadow-[0_2px_2px_rgb(0_0_0/0.25)]">{children}</span>
    </span>
  );
}

const tiles: [string, string][] = [
  ["#ff7a9c", "#F04770"], ["#ffa98c", "#F78C6A"], ["#ffe08f", "#e8b53f"], ["#3fe6b9", "#06b98a"], ["#3fb2d6", "#108AB1"], ["#2a7f98", "#073A4B"],
];

/** Soft clay/glossy tile icon. */
export function ClayIcon({ kind, size = 64, className }: { kind: ClayKind; size?: number; className?: string }) {
  const [a, b] = palette[kind];
  return (
    <span
      aria-hidden
      className={cn("relative inline-grid shrink-0 place-items-center rounded-[30%] shadow-clay", className)}
      style={{ width: size, height: size, background: `linear-gradient(160deg, ${a}, ${b})` }}
    >
      <span className="absolute left-[14%] top-[10%] h-[22%] w-[38%] rotate-[-18deg] rounded-full bg-white/45 blur-[2px]" />
      <svg viewBox="0 0 48 48" width={size * 0.62} height={size * 0.62} fill="white" className="relative drop-shadow-[0_2px_2px_rgb(0_0_0/0.25)]" style={{ color: "white" }}>
        {glyphs[kind]}
      </svg>
    </span>
  );
}
