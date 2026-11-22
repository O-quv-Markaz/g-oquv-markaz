"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";

export const MonthlyChart = dynamic(() => import("./MonthlyChart"), { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> });
