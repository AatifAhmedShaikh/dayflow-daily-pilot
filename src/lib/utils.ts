import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// DayFlow's own type scale (see styles.css), so "text-meta" is read as a size, not a colour
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        "label",
        "caption",
        "meta",
        "body-sm",
        "body",
        "lead",
        "title",
        "heading",
        "display",
        "display-lg",
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
