"use client";

import { useState, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown } from "lucide-react";

type PanelFrameProps = {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  className?: string;
};

export function PanelFrame({
  title,
  icon,
  children,
  collapsible = false,
  defaultOpen = true,
  className = "",
}: PanelFrameProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={`glass glass-lift-sm backdrop-blur-[16px] rounded-[16px] ${className}`}
    >
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 h-10 bg-[rgba(37,42,49,0.6)] text-[var(--text-tertiary)] select-none rounded-t-[16px]"
        onClick={() => collapsible && setOpen(!open)}
        disabled={!collapsible}
      >
        {icon && <span className="text-[var(--text-muted)]">{icon}</span>}
        <span className="text-[10px] font-semibold uppercase tracking-[0.05em]">
          {title}
        </span>
        {collapsible && (
          <ChevronDown
            size={14}
            className={`ml-auto transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
          />
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="p-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
