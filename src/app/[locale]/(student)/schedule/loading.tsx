import { Skeleton } from "@/components/ui/Skeleton";

export default function Loading() {
  return <div role="status" aria-busy className="space-y-4"><Skeleton className="h-9 w-56" /><div className="grid gap-5 lg:grid-cols-2"><Skeleton className="h-56 rounded-card" /><Skeleton className="h-56 rounded-card" /></div><Skeleton className="h-96 rounded-card" /></div>;
}
