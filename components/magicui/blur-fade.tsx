"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

const visible = { opacity: 1, y: 0, filter: "blur(0px)" };
const entering = { opacity: 0.4, y: 8, filter: "blur(4px)" };

// Adapted from https://magicui.design/r/blur-fade.json.
export function BlurFade({ children, enter, className = "" }: {
  children: ReactNode;
  enter: boolean;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const animate = enter && !reducedMotion;

  return (
    <motion.div
      className={`magicui-blur-fade ${className}`}
      initial={animate ? entering : false}
      animate={visible}
      transition={{ duration: animate ? 0.34 : 0, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}
