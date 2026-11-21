"use client";

import { createContext, useCallback, useContext, useMemo, useState, type RefObject } from "react";

/**
 * The page is an app shell: the window never scrolls, an inner container does. Anything that observes scrolling
 * (whileInView, IntersectionObserver, scroll-spy) must use that container as its root, so components read it from here.
 * `undefined` means "no app-shell container (yet)": observers then fall back to the viewport.
 */
const Ctx = createContext<RefObject<HTMLElement | null> | undefined>(undefined);

export const useScrollRoot = () => useContext(Ctx);

/** Returns the callback ref to put on the scroll container, and a provider that exposes it to descendants. */
export function useScrollRootProvider() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const ref = useCallback((node: HTMLElement | null) => setEl(node), []);
  // A fresh ref object only once the element exists, so observers restart against the real root.
  const root = useMemo<RefObject<HTMLElement | null> | undefined>(() => (el ? { current: el } : undefined), [el]);
  const Provider = useCallback(({ children }: { children: React.ReactNode }) => <Ctx.Provider value={root}>{children}</Ctx.Provider>, [root]);
  return { ref, el, Provider };
}
