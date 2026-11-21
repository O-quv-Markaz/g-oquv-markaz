"use client";

import { motion } from "framer-motion";

/**
 * Re-mounts on every navigation, giving each page an enter transition.
 * Opacity + a small slide only: a `filter` or lingering `transform` on this wrapper would become the containing block of
 * every `position: fixed` descendant (the mobile tab bar, dialogs, the QR display), pinning them to the page instead of the screen.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}
