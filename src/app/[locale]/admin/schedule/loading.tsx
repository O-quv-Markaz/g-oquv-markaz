import { Skeleton } from "@/components/ui/Skeleton";

export default function Loading() {
  return <div role="status" aria-busy className="space-y-4"><Skeleton className="h-9 w-48" /><Skeleton className="h-12 w-72" /><Skeleton className="h-[480px] rounded-card" /></div>;
}
