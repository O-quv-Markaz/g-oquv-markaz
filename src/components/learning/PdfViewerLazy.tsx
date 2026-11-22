"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";

/** pdf.js is heavy: downloaded only on the page of a PDF material. */
export const PdfViewer = dynamic(() => import("./PdfViewer"), { ssr: false, loading: () => <Skeleton className="h-96 w-full" /> });
