"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";

/** Recharts is heavy: loaded on demand, never on the server. */
export const ReportChart = dynamic(() => import("./ReportChart"), { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> });
