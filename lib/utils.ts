import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// By default tailwind-merge keeps `ps-8` next to a later `px-3`. Components use
// logical classes (RTL), so a two-sided override has to replace them the way it
// replaces `pl-8`.
const twMerge = extendTailwindMerge({
  extend: {
    conflictingClassGroups: {
      px: ["ps", "pe"],
      mx: ["ms", "me"],
      "inset-x": ["start", "end"],
      "border-w-x": ["border-w-s", "border-w-e"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
