import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Without this, tailwind-merge reads the `micro-lg` font size as a text colour and
// drops the real colour class next to it.
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["micro-lg"] } } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
