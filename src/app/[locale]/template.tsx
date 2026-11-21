"use client";

import { motion } from "framer-motion";

/**
 * Re-mounts on navigation, giving each page a fade-in.
 * Opacity only (the shells add their own slide inside their scroll container): a `filter` or lingering `transform` on this wrapper would become the containing block of
 * every `position: fixed` descendant (the mobile tab bar, dialogs, the QR display), pinning them to the page instead of the screen.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}
