import type {
  ByteAction,
  ByteContextResolution,
  ByteContextRule,
} from "./types";
import {
  DEFAULT_CONTEXT_RULES,
  DEFAULT_EXCLUDE_SELECTOR,
  DEFAULT_PLATFORM_SELECTOR,
} from "./defaults";

const VALID_ACTIONS = new Set<ByteAction>([
  "walk",
  "idle",
  "jump_prep",
  "jump",
  "freefall",
  "glide",
  "air_glide",
  "jetpack",
  "batman_grapple",
  "grapple_hang",
  "air_hover",
  "ladder",
  "dragging",
  "ramen",
  "music",
  "coding",
  "camera",
  "workout",
  "coffee_sip",
  "wave",
  "backflip",
  "sleep",
  "planting",
  "heart",
  "paper_plane",
  "batarang",
]);

export function parseByteAction(raw?: string | null): ByteAction | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toLowerCase() as ByteAction;
  return VALID_ACTIONS.has(normalized) ? normalized : undefined;
}

export interface ValidLedgeOptions {
  allowCardLinks?: boolean;
}

export interface StyleLike {
  display?: string;
  visibility?: string;
  opacity?: string;
  position?: string;
  overflowY?: string;
  overflow?: string;
  borderTopWidth?: string;
  borderTopStyle?: string;
  borderTopColor?: string;
  boxShadow?: string;
  backgroundColor?: string;
}

export interface RectLike {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

const TRANSPARENT_COLOR_RE = /^(?:transparent|rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\))$/i;

function isNonTransparentColor(color?: string): boolean {
  if (!color) return false;
  const trimmed = color.trim();
  if (!trimmed) return false;
  return !TRANSPARENT_COLOR_RE.test(trimmed);
}

export function isExplicitLedge(el: Element): boolean {
  return Boolean(
    el.matches?.("[data-byte-ledge], [data-byte-say], [data-byte-context], .surface-card")
  );
}

export function hasCardVisualStyle(style: StyleLike, parentBackgroundColor?: string): boolean {
  const borderWidth = parseFloat(style.borderTopWidth || "0");
  const borderStyle = (style.borderTopStyle || "").toLowerCase();
  if (
    borderWidth >= 1 &&
    borderStyle !== "none" &&
    borderStyle !== "hidden" &&
    isNonTransparentColor(style.borderTopColor)
  ) {
    return true;
  }

  const shadow = (style.boxShadow || "").trim().toLowerCase();
  if (shadow && shadow !== "none") {
    return true;
  }

  const bg = (style.backgroundColor || "").trim();
  const parentBg = (parentBackgroundColor || "").trim();
  if (isNonTransparentColor(bg) && bg.toLowerCase() !== parentBg.toLowerCase()) {
    return true;
  }

  return false;
}

export function isLikelyFixedOrSticky(
  el: Element,
  getStyle: (node: Element) => StyleLike,
  stopAt?: Element | null
): boolean {
  let cur: Element | null = el;
  while (cur && cur !== stopAt) {
    const pos = (getStyle(cur).position || "").toLowerCase();
    if (pos === "fixed" || pos === "sticky") return true;
    cur = cur.parentElement ?? null;
  }
  return false;
}

export function isElementClippedOrHidden(
  el: Element,
  rect: RectLike,
  getStyle: (node: Element) => StyleLike,
  stopAt?: Element | null
): boolean {
  if (el.getAttribute?.("aria-hidden") === "true") return true;
  let cur: Element | null = el;
  while (cur && cur !== stopAt) {
    if (cur.getAttribute?.("aria-hidden") === "true") return true;
    const st = getStyle(cur);
    const display = (st.display || "").toLowerCase();
    const visibility = (st.visibility || "").toLowerCase();
    const opacity = st.opacity !== undefined && st.opacity !== "" ? parseFloat(st.opacity) : 1;
    if (display === "none" || visibility === "hidden" || visibility === "collapse" || opacity === 0) {
      return true;
    }
    if (cur !== el) {
      const ovY = (st.overflowY || st.overflow || "").toLowerCase();
      if (ovY === "hidden" || ovY === "clip") {
        const cr = cur.getBoundingClientRect?.();
        if (cr && (rect.top < cr.top - 2 || rect.top > cr.bottom + 2)) {
          return true;
        }
      }
    }
    cur = cur.parentElement ?? null;
  }
  return false;
}

export function isValidLedgeElement(
  el: Element,
  excludeSelector: string = DEFAULT_EXCLUDE_SELECTOR,
  options?: ValidLedgeOptions
): boolean {
  if (excludeSelector && el.closest(excludeSelector)) return false;
  if (el.matches("input, textarea, select, label")) return false;
  if (el.matches("a") && !isExplicitLedge(el) && !options?.allowCardLinks) return false;
  if (
    el.matches("button") &&
    !el.matches('[role="tab"].surface-card, [data-byte-ledge], [data-byte-say], [data-byte-context]')
  ) {
    return false;
  }
  return true;
}

export function buildEffectivePlatformSelector(customSelector?: string): string {
  const base = (customSelector || DEFAULT_PLATFORM_SELECTOR).trim();
  const extraTokens = ["[data-byte-say]", "[data-byte-context]"];
  const parts = [base];
  for (const token of extraTokens) {
    if (!base.includes(token)) {
      parts.push(token);
    }
  }
  return parts.join(", ");
}

export function resolvePlatformContext(
  el: Element,
  rules: ByteContextRule[] = DEFAULT_CONTEXT_RULES,
  pathname = "/"
): ByteContextResolution {
  // Check marquee conveyor shortcut first
  if (
    el.getAttribute("data-byte-ledge") === "marquee" ||
    el.closest?.('[data-byte-ledge="marquee"]')
  ) {
    return {
      source: "rule",
      contextId: "marquee",
      rule: rules.find((r) => r.id === "marquee"),
    };
  }

  // Layer 1: Direct inline data-byte-say (+ optional data-byte-action)
  const sayEl = el.hasAttribute?.("data-byte-say")
    ? el
    : el.closest?.("[data-byte-say]");
  if (sayEl) {
    const inlineMessage = sayEl.getAttribute("data-byte-say")?.trim();
    if (inlineMessage) {
      const inlineAction = parseByteAction(sayEl.getAttribute("data-byte-action"));
      return {
        source: "inline",
        contextId: sayEl.getAttribute("data-byte-context")?.trim() || "inline",
        inlineMessage,
        inlineAction,
      };
    }
  }

  // Layer 2a: Explicit data-byte-context lookup by rule id
  const ctxEl = el.hasAttribute?.("data-byte-context")
    ? el
    : el.closest?.("[data-byte-context]");
  const explicitCtxId = ctxEl?.getAttribute("data-byte-context")?.trim();
  if (explicitCtxId) {
    const matched = rules.find((r) => r.id === explicitCtxId);
    if (matched) {
      return {
        source: "rule",
        contextId: matched.id,
        rule: matched,
      };
    }
    return {
      source: "fallback",
      contextId: explicitCtxId,
    };
  }

  // Layer 2b: Ordered declarative rules (selector -> sectionId -> textIncludes -> pathnamePrefix)
  const sectionEl = el.closest?.("section[id]") ?? null;
  const sectionId = sectionEl?.getAttribute?.("id") || "";
  const cardEl = el.closest?.(".surface-card, article, [data-byte-context]") ?? el;
  const cardText = (cardEl.textContent || "").toLowerCase();

  for (const rule of rules) {
    const m = rule.match;
    if (!m) continue;

    let selectorMatched = false;
    let matchedSelectorEl: Element | null = null;
    let sectionMatched = false;
    let textMatched = false;
    let pathMatched = false;
    let hasAnyCondition = false;

    if (m.selector) {
      hasAnyCondition = true;
      if (el.matches?.(m.selector)) {
        matchedSelectorEl = el;
      } else {
        matchedSelectorEl = el.closest?.(m.selector) ?? null;
      }
      selectorMatched = Boolean(matchedSelectorEl);
    }
    if (m.sectionId) {
      hasAnyCondition = true;
      sectionMatched = sectionId === m.sectionId;
    }
    if (m.textIncludes?.length) {
      hasAnyCondition = true;
      const haystack = matchedSelectorEl
        ? (matchedSelectorEl.textContent || "").toLowerCase()
        : cardText;
      textMatched = m.textIncludes.some((kw) => haystack.includes(kw.toLowerCase()));
    }
    if (m.pathnamePrefix) {
      hasAnyCondition = true;
      pathMatched = pathname.startsWith(m.pathnamePrefix);
    }

    if (!hasAnyCondition) continue;

    const allSpecifiedPass =
      (!m.selector || selectorMatched) &&
      (!m.sectionId || sectionMatched) &&
      (!m.textIncludes?.length || textMatched) &&
      (!m.pathnamePrefix || pathMatched);

    if (allSpecifiedPass) {
      return {
        source: "rule",
        contextId: rule.id,
        rule,
      };
    }
  }

  if (sectionId) {
    return {
      source: "fallback",
      contextId: sectionId,
    };
  }

  return {
    source: "fallback",
    contextId: "default",
  };
}
