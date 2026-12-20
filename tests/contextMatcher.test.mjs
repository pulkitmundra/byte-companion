import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildEffectivePlatformSelector,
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
} = {}) {
  const el = {
    tagName: tag.toUpperCase(),
    textContent: text,
    classList: {
      contains: (cls) => classes.includes(cls),
    },
    hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
    getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
    matches: (sel) => {
      const parts = sel.split(",").map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p === ".surface-card") return classes.includes("surface-card");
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
