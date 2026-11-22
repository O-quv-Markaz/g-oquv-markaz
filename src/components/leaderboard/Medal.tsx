import { cn } from "@/lib/utils";

const tones = {
  1: { a: "#FFE58F", b: "#F5B73B", ring: "#B9831A", ribbon: "#F04770" },
  2: { a: "#F1F5F9", b: "#AEB9C7", ring: "#7F8DA0", ribbon: "#108AB1" },
  3: { a: "#F7C9A0", b: "#CD7F47", ring: "#8E5224", ribbon: "#06D7A0" },
} as const;

/** A clay-style 3D medal (pure SVG, themes and animates cheaply). */
export function Medal({ place, size = 72, className }: { place: 1 | 2 | 3; size?: number; className?: string }) {
  const c = tones[place];
  const id = `medal-${place}`;
  return (
    <svg width={size} height={size * 1.15} viewBox="0 0 80 92" className={cn("drop-shadow-[0_8px_8px_rgba(20,30,60,0.25)]", className)} aria-hidden>
      <defs>
        <radialGradient id={id} cx="35%" cy="30%" r="80%"><stop offset="0" stopColor={c.a} /><stop offset="1" stopColor={c.b} /></radialGradient>
      </defs>
      <path d="M22 2h14l10 26H32z" fill={c.ribbon} /><path d="M58 2H44l-10 26h14z" fill={c.ribbon} opacity=".8" />
      <circle cx="40" cy="56" r="32" fill={c.ring} /><circle cx="40" cy="54" r="29" fill={`url(#${id})`} />
      <circle cx="40" cy="54" r="21" fill="none" stroke={c.ring} strokeOpacity=".35" strokeWidth="3" />
      <ellipse cx="29" cy="40" rx="10" ry="5" fill="#fff" opacity=".45" transform="rotate(-30 29 40)" />
      <text x="40" y="64" textAnchor="middle" fontSize="28" fontWeight="800" fill={c.ring} fontFamily="inherit">{place}</text>
    </svg>
  );
}
