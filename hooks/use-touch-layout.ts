import { useMediaQuery } from "@/components/ui/hooks/use-media-query";

// CSS pixels follow the room available to the window. A narrow desktop window
// with a mouse and a tall tablet keep their existing BB layouts.
export const touchQuery = [
  "(pointer: coarse) and (max-width: 767px)",
  "(pointer: coarse) and (max-width: 1024px) and (max-height: 700px)",
].join(", ");

export function useTouchLayout() {
  return useMediaQuery(touchQuery);
}
