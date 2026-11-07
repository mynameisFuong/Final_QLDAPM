"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTranslations } from "next-intl";
import { PlatformIcon } from "./platform-icon";
import type { PlatformIconName } from "../platforms.config";

export type HubDestination = {
  id: string;
  name: string;
  color: string;
  icon: PlatformIconName;
  enabled: boolean;
  route: string;
};

export function PlatformTransition({ destination }: { destination: HubDestination | null }) {
  const t = useTranslations("platforms.transition");
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <AnimatePresence>
      {destination && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.18 }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#020611]/90 px-6 backdrop-blur-xl"
          role="status"
          aria-live="polite"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.86, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0.01 } : { type: "spring", stiffness: 230, damping: 24 }}
            className="w-full max-w-md text-center"
          >
            <motion.div
              animate={reducedMotion ? { scale: 1, rotateY: 0 } : { scale: [1, 1.08, 1], rotateY: [0, 12, 0] }}
              transition={reducedMotion ? { duration: 0.01 } : { duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
              className="mx-auto flex h-24 w-24 items-center justify-center rounded-[28px] border text-white"
              style={{
                borderColor: `${destination.color}AA`,
                background: `linear-gradient(145deg, ${destination.color}, #081329)`,
                boxShadow: `0 0 65px ${destination.color}88`,
              }}
            >
              <PlatformIcon icon={destination.icon} className="h-12 w-12" />
            </motion.div>
            <h2 className="mt-7 text-xl font-bold text-white">
              {destination.enabled
                ? t("opening", { name: destination.name })
                : `${destination.name} Workspace`}
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              {destination.enabled ? t("syncing") : t("preparingWorkspace")}
            </p>
            <div className="mx-auto mt-6 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
              <motion.div
                className="h-full rounded-full"
                style={{ backgroundColor: destination.color, boxShadow: `0 0 14px ${destination.color}` }}
                initial={{ width: "4%" }}
                animate={{ width: "100%" }}
                transition={{ duration: reducedMotion ? 0.05 : 0.68, ease: "easeInOut" }}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
