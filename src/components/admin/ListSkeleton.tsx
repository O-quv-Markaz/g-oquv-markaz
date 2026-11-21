import { Skeleton } from "@/components/ui/Skeleton";

export function ListSkeleton({ cards = false }: { cards?: boolean }) {
  return (
    <div role="status" aria-busy className="space-y-4">
      <div className="flex items-end justify-between gap-3"><div className="space-y-2"><Skeleton className="h-9 w-56" /><Skeleton className="h-4 w-72" /></div><Skeleton className="h-12 w-40" /></div>
      <div className="flex flex-wrap gap-3"><Skeleton className="h-12 min-w-56 flex-1" /><Skeleton className="h-12 w-40" /><Skeleton className="h-12 w-40" /></div>
      {cards ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-52 rounded-card" />)}</div>
      ) : (
        <div className="space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
      )}
    </div>
  );
}
