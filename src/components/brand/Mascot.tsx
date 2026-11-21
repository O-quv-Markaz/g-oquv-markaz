import { cn } from "@/lib/utils";
export type Mood = "happy" | "thinking" | "excited" | "celebrate";

/** Friendly round owl mascot, pure SVG so it themes and animates cheaply. Mood changes eyes, wings and extras. */
export function Mascot({ size = 220, className, mood = "happy" }: { size?: number; className?: string; mood?: Mood }) {
  const closed = mood === "celebrate";
  const pupil = mood === "thinking" ? { dx: -5, dy: -6 } : mood === "excited" ? { dx: 0, dy: 0 } : { dx: 0, dy: 0 };
  const pr = mood === "excited" ? 15 : 12;
  const wingsUp = mood === "excited" || mood === "celebrate";
  return (
    <svg viewBox="0 0 220 220" width={size} height={size} className={cn("overflow-visible", className)} role="img" aria-label="Mascot">
      <defs>
        <linearGradient id="mb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3fb2d6" />
          <stop offset="1" stopColor="#108AB1" />
        </linearGradient>
        <linearGradient id="mf" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#d8f1f9" />
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="204" rx="62" ry="9" fill="#073A4B" opacity=".18" />
      <path d="M52 60 40 26l36 18Z" fill="#108AB1" />
      <path d="m168 60 12-34-36 18Z" fill="#108AB1" />
      <ellipse cx="110" cy="120" rx="76" ry="80" fill="url(#mb)" />
      <ellipse cx="110" cy="146" rx="46" ry="48" fill="url(#mf)" />
      {/* cap */}
      <path d="M58 58 110 36l52 22-52 22Z" fill="#073A4B" />
      <path d="M162 58v26" stroke="#FFD167" strokeWidth="4" strokeLinecap="round" />
      <circle cx="162" cy="88" r="6" fill="#FFD167" />
      {/* eyes */}
      {closed ? (
        <>
          <path d="M60 108q22-26 44 0" fill="none" stroke="#073A4B" strokeWidth="7" strokeLinecap="round" />
          <path d="M116 108q22-26 44 0" fill="none" stroke="#073A4B" strokeWidth="7" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="82" cy="104" r="24" fill="#fff" />
          <circle cx="138" cy="104" r="24" fill="#fff" />
          <circle cx={86 + pupil.dx} cy={106 + pupil.dy} r={pr} fill="#073A4B" />
          <circle cx={134 + pupil.dx} cy={106 + pupil.dy} r={pr} fill="#073A4B" />
          <circle cx={90 + pupil.dx} cy={101 + pupil.dy} r="4.5" fill="#fff" />
          <circle cx={138 + pupil.dx} cy={101 + pupil.dy} r="4.5" fill="#fff" />
          {mood === "thinking" && <path d="M114 70q22-12 42 2" fill="none" stroke="#073A4B" strokeWidth="5" strokeLinecap="round" />}
        </>
      )}
      <circle cx="58" cy="132" r="9" fill="#F04770" opacity={mood === "happy" || mood === "thinking" ? 0.35 : 0.6} />
      <circle cx="162" cy="132" r="9" fill="#F04770" opacity={mood === "happy" || mood === "thinking" ? 0.35 : 0.6} />
      {mood === "celebrate" || mood === "excited" ? (
        <ellipse cx="110" cy="134" rx="10" ry="12" fill="#FFD167" />
      ) : (
        <path d="M100 126h20l-10 16Z" fill="#FFD167" />
      )}
      <ellipse cx="88" cy="196" rx="16" ry="7" fill="#F78C6A" />
      <ellipse cx="132" cy="196" rx="16" ry="7" fill="#F78C6A" />
      {/* wings */}
      {wingsUp ? (
        <>
          <ellipse cx="34" cy="96" rx="15" ry="32" fill="#0a6c8a" transform="rotate(-24 34 96)" />
          <ellipse cx="186" cy="96" rx="15" ry="32" fill="#0a6c8a" transform="rotate(24 186 96)" />
        </>
      ) : mood === "thinking" ? (
        <>
          <ellipse cx="38" cy="132" rx="16" ry="32" fill="#0a6c8a" transform="rotate(18 38 132)" />
          <ellipse cx="156" cy="150" rx="15" ry="28" fill="#0a6c8a" transform="rotate(50 156 150)" />
        </>
      ) : (
        <>
          <g className="animate-wave" style={{ transformBox: "fill-box", transformOrigin: "50% 80%" }}>
            <ellipse cx="38" cy="132" rx="16" ry="32" fill="#0a6c8a" transform="rotate(18 38 132)" />
          </g>
          <ellipse cx="182" cy="136" rx="16" ry="32" fill="#0a6c8a" transform="rotate(-18 182 136)" />
        </>
      )}
      {mood === "excited" && (
        <g fill="#FFD167">
          <path d="m20 40 4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" />
          <path d="m196 30 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" />
        </g>
      )}
      {mood === "celebrate" && (
        <g>
          <circle cx="24" cy="40" r="5" fill="#F04770" />
          <circle cx="200" cy="48" r="5" fill="#06D7A0" />
          <rect x="188" y="18" width="10" height="10" rx="2" fill="#FFD167" transform="rotate(25 193 23)" />
          <rect x="14" y="70" width="9" height="9" rx="2" fill="#F78C6A" transform="rotate(-20 18 74)" />
        </g>
      )}
      {mood === "thinking" && (
        <g>
          <circle cx="178" cy="40" r="5" fill="#fff" opacity=".9" />
          <circle cx="192" cy="24" r="8" fill="#fff" opacity=".9" />
          <text x="204" y="14" fontSize="20" fontWeight="700" fill="#FFD167" fontFamily="sans-serif">?</text>
        </g>
      )}
    </svg>
  );
}
