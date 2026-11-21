import { cn } from "@/lib/utils";

const tones = ["from-[#ff7a9c] to-pink", "from-[#ffa98c] to-coral", "from-[#ffe08f] to-[#e8b53f]", "from-[#3fe6b9] to-[#06b98a]", "from-[#3fb2d6] to-primary"];

/** Avatar with a friendly gradient fallback built from the initials. */
export function UserAvatar({ name, url, size = 40, className }: { name: string; url?: string | null; size?: number; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
  const tone = tones[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % tones.length]!;
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-display font-bold text-white shadow-clay", !url && `bg-gradient-to-br ${tone}`, className)}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {url ? // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" /> : initials}
    </span>
  );
}
