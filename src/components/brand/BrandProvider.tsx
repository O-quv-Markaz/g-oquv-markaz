"use client";

import { createContext, useContext } from "react";
import type { CenterProfile } from "@/lib/center-core";

const Ctx = createContext<CenterProfile | null>(null);
export function BrandProvider({ center, children }: { center: CenterProfile; children: React.ReactNode }) { return <Ctx.Provider value={center}>{children}</Ctx.Provider>; }
/** The editable center profile (name, logo, contacts). Never read src/config/brand.ts in components. */
export function useBrand(): CenterProfile {
  const c = useContext(Ctx);
  if (!c) throw new Error("useBrand needs <BrandProvider>");
  return c;
}
