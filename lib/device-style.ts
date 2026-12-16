import type { DeviceToggle } from "./device-toggle";

// Content scripts are mounted once per BB frontend generation. Listen for
// device settings even while disabled, then drop both listeners on teardown.
export function mountDeviceStyle(
  signal: AbortSignal,
  id: string,
  toggle: DeviceToggle,
  css: string,
  observe?: (style: HTMLStyleElement) => () => void,
) {
  if (signal.aborted || typeof document === "undefined") return;
  const style = document.createElement("style");
  style.dataset.superpowers = id;
  style.textContent = css;
  const refresh = () => {
    if (toggle.get() && !signal.aborted) {
      if (!style.isConnected) document.head.append(style);
    } else style.remove();
  };
  refresh();
  const unsubscribe = toggle.subscribe(refresh);
  const detach = observe?.(style);
  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    detach?.();
    unsubscribe();
    style.remove();
  };
  signal.addEventListener("abort", dispose, { once: true });
  return dispose;
}
