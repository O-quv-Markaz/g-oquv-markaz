import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-[#2fb0d6] to-deep font-display text-xl font-bold text-sun shadow-clay">
        {brand.name.charAt(0)}
      </span>
      <span className="font-display text-xl font-bold tracking-tight">{brand.name}</span>
    </span>
  );
}
