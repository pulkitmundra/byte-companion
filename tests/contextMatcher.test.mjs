import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildEffectivePlatformSelector,
  hasCardVisualStyle,
  isElementClippedOrHidden,
  isExplicitLedge,
  isLikelyFixedOrSticky,
  isValidLedgeElement,
  parseByteAction,
  resolvePlatformContext,
} from "../dist/index.js";

function makeEl({
  attrs = {},
  classes = [],
  tag = "div",
  text = "",
  sectionId = "",
  parent = null,
  rect = null,
} = {}) {
  const el = {
    tagName: tag.toUpperCase(),
    textContent: text,
    parentElement: parent,
    getBoundingClientRect: () => rect || { top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100 },
    classList: {
      contains: (cls) => classes.includes(cls),
    },
    hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
    getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
    matches: (sel) => {
      const parts = sel.split(",").map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p === ".surface-card") return classes.includes("surface-card");
        if (p === "article") return el.tagName === "ARTICLE";
        if (p === "a") return el.tagName === "A";
        if (p === "button") return el.tagName === "BUTTON";
        if (p === "input") return el.tagName === "INPUT";
        if (p === "header") return el.tagName === "HEADER";
        if (p === "[role='dialog']") return attrs.role === "dialog";
        if (p === "[data-no-byte]") return el.hasAttribute("data-no-byte");
        if (p === "[data-byte-ledge]") return el.hasAttribute("data-byte-ledge");
        if (p === '[data-byte-ledge="marquee"]') return attrs["data-byte-ledge"] === "marquee";
        if (p === "[data-byte-say]") return el.hasAttribute("data-byte-say");
        if (p === "[data-byte-context]") return el.hasAttribute("data-byte-context");
        if (p === '[role="tab"].surface-card') return attrs.role === "tab" && classes.includes("surface-card");
        if (p === ".custom-row") return classes.includes("custom-row");
        return false;
      });
    },
    closest: (sel) => {
      if (sel === "section[id]") {
        if (sectionId) {
          return { getAttribute: (k) => (k === "id" ? sectionId : null) };
        }
        return parent ? parent.closest(sel) : null;
      }
      if (el.matches(sel)) return el;
      return parent ? parent.closest(sel) : null;
    },
  };
  return el;
}

test("parseByteAction validates known actions and ignores unknown strings", () => {
  assert.equal(parseByteAction("coding"), "coding");
  assert.equal(parseByteAction(" COFFEE_SIP "), "coffee_sip");
  assert.equal(parseByteAction("fly_to_mars"), undefined);
  assert.equal(parseByteAction(null), undefined);
});

test("buildEffectivePlatformSelector auto-discovers data-byte-say and data-byte-context", () => {
  const sel = buildEffectivePlatformSelector(".my-card");
  assert.match(sel, /\.my-card/);
  assert.match(sel, /\[data-byte-say\]/);
  assert.match(sel, /\[data-byte-context\]/);
});

test("isValidLedgeElement excludes headers, dialogs, data-no-byte, inputs, and plain buttons", () => {
  assert.equal(isValidLedgeElement(makeEl({ classes: ["surface-card"] })), true);
  assert.equal(isValidLedgeElement(makeEl({ tag: "input" })), false);
  assert.equal(isValidLedgeElement(makeEl({ tag: "button" })), false);
  assert.equal(
    isValidLedgeElement(makeEl({ tag: "button", attrs: { "data-byte-say": "Click me!" } })),
    true
  );
  const forbiddenParent = makeEl({ attrs: { "data-no-byte": "true" } });
  assert.equal(isValidLedgeElement(makeEl({ parent: forbiddenParent })), false);
});

test("resolvePlatformContext respects 4-layer priority: data-byte-say > data-byte-context > rules > fallback", () => {
  const rules = [
    {
      id: "pricing",
      match: { sectionId: "pricing" },
      actions: ["coffee_sip"],
      messages: ["Rule pricing"],
    },
    {
      id: "rust-card",
      match: { textIncludes: ["rust"] },
      actions: ["coding"],
      messages: ["Rule rust"],
    },
    {
      id: "custom-sel",
      match: { selector: ".custom-row" },
      actions: ["wave"],
      messages: ["Rule selector"],
    },
    {
      id: "docs-route",
      match: { pathnamePrefix: "/docs" },
      actions: ["coffee_sip"],
      messages: ["Rule docs"],
    },
  ];

  // Layer 1: inline data-byte-say wins even inside a matching section and keyword card
  const inlineEl = makeEl({
    attrs: { "data-byte-say": "Hello from inline!", "data-byte-action": "backflip", "data-byte-context": "pricing" },
    sectionId: "pricing",
    text: "Written in Rust",
  });
  const r1 = resolvePlatformContext(inlineEl, rules, "/docs");
  assert.equal(r1.source, "inline");
  assert.equal(r1.inlineMessage, "Hello from inline!");
  assert.equal(r1.inlineAction, "backflip");

  // Layer 2a: explicit data-byte-context beats text/selector scanning
  const ctxEl = makeEl({
    attrs: { "data-byte-context": "pricing" },
    classes: ["custom-row"],
    text: "Rust engine",
  });
  const r2 = resolvePlatformContext(ctxEl, rules, "/");
  assert.equal(r2.source, "rule");
  assert.equal(r2.contextId, "pricing");

  // Layer 2b: ordered rules match text, selector, and pathnamePrefix
  assert.equal(
    resolvePlatformContext(makeEl({ text: "Fast Rust binary" }), rules, "/").contextId,
    "rust-card"
  );
  assert.equal(
    resolvePlatformContext(makeEl({ classes: ["custom-row"] }), rules, "/").contextId,
    "custom-sel"
  );
  assert.equal(
    resolvePlatformContext(makeEl({ text: "Getting started" }), rules, "/docs/intro").contextId,
    "docs-route"
  );

  // Marquee shortcut
  assert.equal(
    resolvePlatformContext(makeEl({ attrs: { "data-byte-ledge": "marquee" } }), rules, "/").contextId,
    "marquee"
  );

  // Fallback
  const rFallback = resolvePlatformContext(makeEl({ text: "Random text" }), rules, "/");
  assert.equal(rFallback.source, "fallback");
  assert.equal(rFallback.contextId, "default");
});

test("resolvePlatformContext checks textIncludes on the matched selector ancestor", () => {
  const rules = [
    {
      id: "row-acme",
      match: {
        sectionId: "work",
        selector: ".custom-row",
        textIncludes: ["acme"],
      },
      actions: ["coding"],
      messages: ["Rule acme"],
    },
  ];
  const rowEl = makeEl({
    classes: ["custom-row"],
    sectionId: "work",
    text: "Acme Corp - Senior Engineer",
  });
  const childDivider = makeEl({
    classes: ["role-divider"],
    text: "Promoted to Staff Engineer",
    parent: rowEl,
  });
  const res = resolvePlatformContext(childDivider, rules, "/");
  assert.equal(res.source, "rule");
  assert.equal(res.contextId, "row-acme");
});

test("zero personal or portfolio-specific strings leak into src/", () => {
  const srcDir = path.resolve(process.cwd(), "src");
  const forbidden = [
    "Turing",
    "Cogent",
    "Arcgate",
    "LaNet",
    "CareBravo",
    "Sila",
    "Crunchyroll",
    "Buds3",
    "NVR",
    "data-hero-portrait",
    "data-hero-ledger",
    "next/navigation",
    "@/lib/",
    "contactIntents",
    "marqueeState",
    "viewTransitionCoordinator",
  ];

  for (const entry of fs.readdirSync(srcDir)) {
    const filePath = path.join(srcDir, entry);
    if (!fs.statSync(filePath).isFile()) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    const scrubbed = raw
      .replaceAll("Byte by Pulkit Mundra", "")
      .replaceAll("https://pulkitmundra.com/projects/byte-companion", "");
    for (const token of forbidden) {
      assert.equal(
        scrubbed.toLowerCase().includes(token.toLowerCase()),
        false,
        `Found forbidden token "${token}" in src/${entry}`
      );
    }
    assert.equal(
      scrubbed.toLowerCase().includes("pulkit"),
      false,
      `Found unexpected "pulkit" reference in src/${entry}`
    );
  }
});

test("isExplicitLedge detects explicit attributes and .surface-card", () => {
  assert.equal(isExplicitLedge(makeEl({ classes: ["surface-card"] })), true);
  assert.equal(isExplicitLedge(makeEl({ attrs: { "data-byte-ledge": "true" } })), true);
  assert.equal(isExplicitLedge(makeEl({ attrs: { "data-byte-say": "Hi" } })), true);
  assert.equal(isExplicitLedge(makeEl({ attrs: { "data-byte-context": "docs" } })), true);
  assert.equal(isExplicitLedge(makeEl({ tag: "article" })), false);
});

test("hasCardVisualStyle detects borders, shadows, and distinct backgrounds", () => {
  assert.equal(
    hasCardVisualStyle({ borderTopWidth: "1px", borderTopStyle: "solid", borderTopColor: "rgb(200, 200, 200)" }, "rgb(255, 255, 255)"),
    true
  );
  assert.equal(
    hasCardVisualStyle({ borderTopWidth: "1px", borderTopStyle: "solid", borderTopColor: "rgba(0, 0, 0, 0)" }, "rgb(255, 255, 255)"),
    false
  );
  assert.equal(
    hasCardVisualStyle({ boxShadow: "0 4px 12px rgba(0, 0, 0, 0.1)" }, "rgb(255, 255, 255)"),
    true
  );
  assert.equal(
    hasCardVisualStyle({ backgroundColor: "rgb(245, 245, 245)" }, "rgb(255, 255, 255)"),
    true
  );
  assert.equal(
    hasCardVisualStyle({ backgroundColor: "rgb(255, 255, 255)", boxShadow: "none", borderTopWidth: "0px" }, "rgb(255, 255, 255)"),
    false
  );
});

test("isLikelyFixedOrSticky detects fixed/sticky nodes and ancestors", () => {
  const stickyParent = makeEl();
  const child = makeEl({ parent: stickyParent });
  const styles = new Map([
    [stickyParent, { position: "sticky" }],
    [child, { position: "static" }],
  ]);
  assert.equal(isLikelyFixedOrSticky(child, (el) => styles.get(el) || {}), true);

  const staticParent = makeEl();
  const staticChild = makeEl({ parent: staticParent });
  const staticStyles = new Map([
    [staticParent, { position: "relative" }],
    [staticChild, { position: "static" }],
  ]);
  assert.equal(isLikelyFixedOrSticky(staticChild, (el) => staticStyles.get(el) || {}), false);
});

test("isElementClippedOrHidden rejects hidden, transparent, aria-hidden, and top-clipped nodes", () => {
  const hiddenEl = makeEl();
  assert.equal(
    isElementClippedOrHidden(hiddenEl, hiddenEl.getBoundingClientRect(), () => ({ display: "none" })),
    true
  );
  assert.equal(
    isElementClippedOrHidden(hiddenEl, hiddenEl.getBoundingClientRect(), () => ({ visibility: "hidden" })),
    true
  );
  assert.equal(
    isElementClippedOrHidden(hiddenEl, hiddenEl.getBoundingClientRect(), () => ({ opacity: "0" })),
    true
  );
  const ariaEl = makeEl({ attrs: { "aria-hidden": "true" } });
  assert.equal(
    isElementClippedOrHidden(ariaEl, ariaEl.getBoundingClientRect(), () => ({})),
    true
  );

  const clipParent = makeEl({ rect: { top: 200, bottom: 400, left: 0, right: 300, width: 300, height: 200 } });
  const clippedChild = makeEl({
    parent: clipParent,
    rect: { top: 100, bottom: 260, left: 0, right: 200, width: 200, height: 160 },
  });
  const clipStyles = new Map([
    [clipParent, { overflowY: "hidden" }],
    [clippedChild, {}],
  ]);
  assert.equal(
    isElementClippedOrHidden(clippedChild, clippedChild.getBoundingClientRect(), (el) => clipStyles.get(el) || {}),
    true
  );
});

test("isValidLedgeElement handles card links only when explicit or allowCardLinks is true", () => {
  const plainLink = makeEl({ tag: "a" });
  assert.equal(isValidLedgeElement(plainLink), false);
  assert.equal(isValidLedgeElement(plainLink, undefined, { allowCardLinks: true }), true);
  assert.equal(isValidLedgeElement(makeEl({ tag: "a", attrs: { "data-byte-ledge": "true" } })), true);
});

