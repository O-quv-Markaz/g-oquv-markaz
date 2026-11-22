"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";

export const PnlChart = dynamic(() => import("./PnlChartInner"), { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> });
