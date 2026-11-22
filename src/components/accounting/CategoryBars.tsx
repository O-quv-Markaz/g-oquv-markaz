"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";

/** Expenses by category (a lazily loaded chart: only fetched when the section is opened). */
export const CategoryBars = dynamic(() => import("./CategoryBarsInner"), { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> });
