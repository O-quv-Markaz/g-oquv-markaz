import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse motion-reduce:animate-none rounded-2xl bg-line/70", className)} />;
}
