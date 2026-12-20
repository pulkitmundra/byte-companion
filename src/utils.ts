export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const BOT_UA_RE =
  /googlebot|bingbot|slurp|duckduckbot|baiduspider|yandex|facebookexternalhit|twitterbot|linkedinbot|whatsapp|applebot|lighthouse|pagespeed/i;

export function isBotUserAgent(): boolean {
  if (typeof navigator === "undefined") return false;
  return BOT_UA_RE.test(navigator.userAgent || "");
}

export function sanitizeSvgIdPrefix(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || "bc";
}
