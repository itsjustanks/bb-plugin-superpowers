// Messenger time: "14:05" today, "Yesterday", a weekday within the week,
// then a short date. Formatting follows the list's locale.
import type { Translator } from "./i18n";

const DAY = 86_400_000;

export function formatChatTime(at: number, now: number, { locale, t }: Translator): string {
  if (at <= 0) return "";
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const date = new Date(at);
  if (at >= startOfToday) {
    return date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  }
  if (at >= startOfToday - DAY) return t("time.yesterday");
  if (at >= startOfToday - 6 * DAY) return date.toLocaleDateString(locale, { weekday: "short" });
  if (date.getFullYear() === today.getFullYear()) {
    return date.toLocaleDateString(locale, { day: "numeric", month: "short" });
  }
  return date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Fit the trailing edge on folded screens. Keep the full value in the title. */
export function shortChatTime(at: number, now: number, i18n: Translator): string {
  if (at <= 0) return "";
  const ms = now - at;
  if (ms < 60_000) return i18n.t("focus.now");
  if (ms < 3_600_000) return i18n.t("focus.minutes", { count: Math.floor(ms / 60_000) });
  if (ms < DAY) return i18n.t("focus.hours", { count: Math.floor(ms / 3_600_000) });
  if (ms < 7 * DAY) return i18n.t("focus.days", { count: Math.floor(ms / DAY) });
  return formatChatTime(at, now, i18n);
}
