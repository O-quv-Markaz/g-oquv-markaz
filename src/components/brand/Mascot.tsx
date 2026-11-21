/** Friendly round owl mascot, pure SVG so it themes and animates cheaply. */
export function Mascot({ size = 220, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 220 220" width={size} height={size} className={className} role="img" aria-label="Mascot">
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
      {/* ears */}
      <path d="M52 60 40 26l36 18Z" fill="#108AB1" />
      <path d="m168 60 12-34-36 18Z" fill="#108AB1" />
      {/* body */}
      <ellipse cx="110" cy="120" rx="76" ry="80" fill="url(#mb)" />
      <ellipse cx="110" cy="146" rx="46" ry="48" fill="url(#mf)" />
      {/* cap */}
      <path d="M58 58 110 36l52 22-52 22Z" fill="#073A4B" />
      <path d="M162 58v26" stroke="#FFD167" strokeWidth="4" strokeLinecap="round" />
      <circle cx="162" cy="88" r="6" fill="#FFD167" />
      {/* eyes */}
      <circle cx="82" cy="104" r="24" fill="#fff" />
      <circle cx="138" cy="104" r="24" fill="#fff" />
      <circle cx="86" cy="106" r="12" fill="#073A4B" />
      <circle cx="134" cy="106" r="12" fill="#073A4B" />
      <circle cx="90" cy="101" r="4.5" fill="#fff" />
      <circle cx="138" cy="101" r="4.5" fill="#fff" />
      {/* cheeks + beak */}
      <circle cx="58" cy="132" r="9" fill="#F04770" opacity=".35" />
      <circle cx="162" cy="132" r="9" fill="#F04770" opacity=".35" />
      <path d="M100 126h20l-10 16Z" fill="#FFD167" />
      {/* feet */}
      <ellipse cx="88" cy="196" rx="16" ry="7" fill="#F78C6A" />
      <ellipse cx="132" cy="196" rx="16" ry="7" fill="#F78C6A" />
      {/* waving wing */}
      <g className="origin-[44px_130px] animate-wave" style={{ transformBox: "fill-box" }}>
        <ellipse cx="38" cy="132" rx="16" ry="32" fill="#0a6c8a" transform="rotate(18 38 132)" />
      </g>
      <ellipse cx="182" cy="136" rx="16" ry="32" fill="#0a6c8a" transform="rotate(-18 182 136)" />
    </svg>
  );
}
