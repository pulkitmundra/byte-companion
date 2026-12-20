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

export function isValidLedgeElement(
  el: Element,
  excludeSelector: string = DEFAULT_EXCLUDE_SELECTOR
): boolean {
  if (excludeSelector && el.closest(excludeSelector)) return false;
  if (el.matches("input, textarea, select, label")) return false;
  if (el.matches("a") && !el.classList.contains("surface-card")) return false;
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
  const cardEl = el.closest?.(".surface-card") ?? el;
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
