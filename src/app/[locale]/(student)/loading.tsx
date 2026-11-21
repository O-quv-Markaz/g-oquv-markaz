import { Skeleton } from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <div className="space-y-5" role="status" aria-busy>
      <Skeleton className="h-56 rounded-tile" />
      <div className="grid gap-5 md:grid-cols-2"><Skeleton className="h-44 rounded-card" /><Skeleton className="h-44 rounded-card" /></div>
      <Skeleton className="h-64 rounded-card" />
    </div>
  );
}
