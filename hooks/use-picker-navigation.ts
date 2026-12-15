import { useRef, type KeyboardEvent } from "react";

/** Keep keys in a picker. Never focus a search field on opening a phone drawer. */
export function usePickerNavigation<T extends HTMLElement>(
  selector: string, query: string, setQuery: (s: string) => void, choose: (split: boolean) => void,
) {
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<T>(null);
  const search = (value: string) => {
    setQuery(value);
    if (list.current) list.current.scrollTop = 0;
  };
  const clear = (event: { preventDefault(): void; isComposing?: boolean }) => {
    if (event.isComposing) { event.preventDefault(); return; }
    if (!query) return;
    event.preventDefault();
    search("");
    input.current?.focus({ preventScroll: true });
  };
  const inputKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    if (event.key === "Escape") clear(event);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      list.current?.querySelector<HTMLElement>(selector)?.focus();
    }
    if (event.key === "Enter" && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      choose(event.metaKey || event.ctrlKey);
    }
  };
  const listKey = (event: KeyboardEvent<T>) => {
    if (event.defaultPrevented || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(selector)];
    const i = items.indexOf(event.target as HTMLElement);
    if (i < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && !i) input.current?.focus();
    else items[i + (event.key === "ArrowUp" ? -1 : 1)]?.focus();
  };
  return { input, list, search, clear, inputKey, listKey };
}
