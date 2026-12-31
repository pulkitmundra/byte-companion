import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const distDir = path.resolve(process.cwd(), "examples/minimal-vite/dist");
if (!fs.existsSync(path.join(distDir, "index.html"))) {
  throw new Error(
    "examples/minimal-vite/dist/index.html not found. Run `npm run build` in examples/minimal-vite first."
  );
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

const SEED_RANDOM_SCRIPT = () => {
  let seed = 42;
  Math.random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (urlPath === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }
  const filePath = path.join(distDir, urlPath === "/" ? "index.html" : urlPath);
  if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

async function withIsolatedPage(browser, baseUrl, opts = {}) {
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: opts.reducedMotion || "no-preference",
  });
  const page = await context.newPage();
  await page.addInitScript(SEED_RANDOM_SCRIPT);
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  page.on("response", (resp) => {
    if (resp.status() >= 400) errors.push(`http ${resp.status()}: ${resp.url()}`);
  });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  return { context, page, errors };
}

let browser;
try {
  const { chromium } = await import("playwright");
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;

  const launchOpts = { headless: true };
  if (process.env.PLAYWRIGHT_CHROME_PATH) {
    launchOpts.executablePath = process.env.PLAYWRIGHT_CHROME_PATH;
  } else if (fs.existsSync("/usr/bin/google-chrome")) {
    launchOpts.executablePath = "/usr/bin/google-chrome";
  }
  browser = await chromium.launch(launchOpts);

  // Scenario 1: Props, useByte() controls, summon, drag-fling, Ask + Escape focus restore
  {
    const { context, page, errors } = await withIsolatedPage(browser, baseUrl);
    await page.waitForSelector(".bc-sprite-svg", { timeout: 5000 });

    const cssVars = await page.evaluate(() => {
      const root = document.querySelector("[style*='--bc-scale']");
      const sprite = document.querySelector(".bc-sprite-svg");
      const rs = root ? getComputedStyle(root) : null;
      const ss = sprite ? getComputedStyle(sprite) : null;
      return {
        scale: rs?.getPropertyValue("--bc-scale").trim(),
        accent: rs?.getPropertyValue("--bc-accent").trim(),
        spriteTransform: ss?.transform,
      };
    });
    assert.equal(cssVars.scale, "1.15");
    assert.equal(cssVars.accent, "#ec4899");
    assert.ok(cssVars.spriteTransform?.includes("1.15"), `Expected scaled matrix, got ${cssVars.spriteTransform}`);

    await page.click("#btn-byte-say");
    await page.waitForFunction(
      () => document.querySelector(".bc-bubble")?.textContent?.includes("Copied to clipboard!"),
      { timeout: 4000 }
    );

    await page.click("#btn-byte-trick");
    await page.waitForFunction(
      () => Boolean(document.querySelector(".bc-char-wrap")),
      { timeout: 3000 }
    );

    await page.locator("article[data-byte-say]").dblclick({ position: { x: 80, y: 16 } });
    await page.waitForFunction(
      () => Boolean(document.querySelector(".bc-char-wrap")?.getAttribute("style")?.includes("translate3d")),
      { timeout: 4000 }
    );

    const beforeBox = await page.locator(".bc-char-wrap").boundingBox();
    assert.ok(beforeBox && beforeBox.width > 0 && beforeBox.height > 0);
    await page.mouse.move(beforeBox.x + beforeBox.width / 2, beforeBox.y + beforeBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(beforeBox.x + 140, beforeBox.y - 90, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(
      (prevX) => {
        const b = document.querySelector(".bc-char-wrap")?.getBoundingClientRect();
        return Boolean(b && Math.abs(b.x - prevX) > 2);
      },
      beforeBox.x,
      { timeout: 4000 }
    );

    await page.click("#btn-byte-sleep");
    await page.waitForFunction(
      () => document.querySelector(".bc-bubble")?.textContent?.length > 0,
      { timeout: 4000 }
    );
    await page.click("#btn-byte-wake");
    await page.waitForSelector(".bc-stage", { timeout: 4000 });

    await page.click("button.bc-dock-btn-compact-trigger");
    await page.waitForSelector("button.bc-dock-btn-ask", { timeout: 3000 });
    await page.click("button.bc-dock-btn-ask");
    await page.waitForSelector(".bc-popover", { timeout: 3000 });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelectorAll(".bc-popover").length === 0, { timeout: 3000 });
    await page.waitForFunction(
      () => document.activeElement?.className?.includes("bc-dock-btn-ask"),
      { timeout: 3000 }
    );

    assert.deepEqual(errors, [], `Scenario 1 errors: ${errors.join("\n")}`);
    await context.close();
  }

  // Scenario 2: Hide persists across reload, show() restores
  {
    const { context, page, errors } = await withIsolatedPage(browser, baseUrl);
    await page.waitForSelector(".bc-stage", { timeout: 5000 });
    await page.click("#btn-byte-hide");
    await page.waitForFunction(() => document.querySelectorAll(".bc-stage").length === 0, { timeout: 3000 });
    assert.equal(await page.evaluate(() => localStorage.getItem("byte-companion:hidden")), "1");
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.locator(".bc-stage").count(), 0);
    await page.click("#btn-byte-show");
    await page.waitForSelector(".bc-stage", { timeout: 4000 });
    assert.equal(await page.evaluate(() => localStorage.getItem("byte-companion:hidden")), null);
    assert.deepEqual(errors, [], `Scenario 2 errors: ${errors.join("\n")}`);
    await context.close();
  }

  // Scenario 3: prefers-reduced-motion: reduce
  {
    const { context, page, errors } = await withIsolatedPage(browser, baseUrl, {
      reducedMotion: "reduce",
    });
    await page.waitForSelector(".bc-stage", { timeout: 5000 });
    const stageTransition = await page.evaluate(
      () => getComputedStyle(document.querySelector(".bc-stage")).transitionProperty
    );
    assert.equal(stageTransition, "none");
    assert.deepEqual(errors, [], `Scenario 3 errors: ${errors.join("\n")}`);
    await context.close();
  }

  console.log("E2E_SMOKE_ALL_SCENARIOS_PASSED");
} finally {
  if (browser) await browser.close();
  server.close();
}
