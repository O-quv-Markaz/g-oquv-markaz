"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";

/** Recharts is heavy: it is fetched only when a page that shows the chart is opened, and never on the server. */
export const WeeklyChart = dynamic(() => import("./WeeklyChart").then((m) => m.WeeklyChart), {
  ssr: false,
  loading: () => <Skeleton className="mt-4 h-48 w-full" />,
});
