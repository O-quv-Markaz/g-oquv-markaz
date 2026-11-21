/** The element that scrolls the page (an app-shell container, not the window). */
export const SCROLL_ROOT_ATTR = "data-scroll-root";

export function getScrollRoot(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.querySelector<HTMLElement>(`[${SCROLL_ROOT_ATTR}]`);
}

export function scrollMainToTop(behavior: ScrollBehavior = "smooth") {
  const r = getScrollRoot();
  if (r) r.scrollTo({ top: 0, behavior });
  else window.scrollTo({ top: 0, behavior });
}

let locks = 0;
/** Locks scrolling of the main container (and the body) while a modal is open. Returns the unlock function. */
export function lockScroll(): () => void {
  const r = getScrollRoot();
  locks++;
  if (r) r.style.overflowY = "hidden";
  document.body.style.overflow = "hidden";
  return () => {
    locks = Math.max(0, locks - 1);
    if (locks === 0) {
      getScrollRoot()?.style.removeProperty("overflow-y");
      document.body.style.overflow = "";
    }
  };
}
