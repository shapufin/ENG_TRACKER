import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Without this, tailwind-merge reads the custom font sizes as text colours and
// drops the real colour class next to it, and keeps two elevations side by side.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["micro", "micro-lg", "dense", "page-title", "kpi"],
      shadow: ["card", "pop", "lift", "node", "node-hover"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
