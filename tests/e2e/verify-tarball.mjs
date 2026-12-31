import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const repoRoot = process.cwd();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "byte-companion-tgz-"));
let browser;
let server;

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const SEED_RANDOM_SCRIPT = () => {
  let seed = 1337;
  Math.random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
};

try {
  // 1. Pack the real npm tarball just like users install it
  const packJson = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", tmpDir], repoRoot));
  const tgzName = packJson[0].filename;
  const tgzPath = path.join(tmpDir, tgzName);
  assert.ok(fs.existsSync(tgzPath), `Expected packed tarball at ${tgzPath}`);
  const filePaths = new Set(packJson[0].files.map((f) => f.path));
  assert.ok(filePaths.has("dist/index.js"));
  assert.ok(filePaths.has("dist/index.cjs"));
  assert.ok(filePaths.has("dist/index.d.ts"));
  assert.ok(filePaths.has("dist/index.d.cts"));
  assert.ok(filePaths.has("dist/sound.js"));
  assert.ok(filePaths.has("dist/sound.cjs"));
  assert.ok(filePaths.has("dist/sound.d.ts"));
  assert.ok(filePaths.has("dist/sound.d.cts"));
  assert.ok(filePaths.has("dist/styles.css"));
  for (const forbidden of ["tests/", ".github/", "examples/"]) {
    assert.ok(![...filePaths].some((p) => p.startsWith(forbidden)), `Tarball leaked ${forbidden}`);
  }
  console.log("TARBALL_CONTENTS_OK:", tgzName, `${packJson[0].files.length} files`);

  // 2. Create a clean dummy consumer project installing the REAL .tgz
  const appDir = path.join(tmpDir, "consumer");
  fs.mkdirSync(path.join(appDir, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(appDir, "package.json"),
    JSON.stringify(
      {
        name: "byte-dummy-consumer",
        private: true,
        type: "module",
        scripts: { build: "vite build" },
        dependencies: {
          "byte-companion": `file:${tgzPath}`,
          react: "^19.1.0",
          "react-dom": "^19.1.0",
        },
        devDependencies: {
          "@types/react": "^19.0.0",
          "@types/react-dom": "^19.0.0",
          "@vitejs/plugin-react": "^4.3.4",
          typescript: "^5.8.0",
          vite: "^6.2.0",
        },
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(appDir, "vite.config.ts"),
    'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\nexport default defineConfig({ plugins: [react()] });\n'
  );
  fs.writeFileSync(
    path.join(appDir, "index.html"),
    '<!doctype html><html><head><meta charset="utf-8"><title>Byte Dummy Consumer</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n'
  );

  // Strict NodeNext ESM + CJS consumer typecheck files
  fs.writeFileSync(
    path.join(appDir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          jsx: "react-jsx",
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        include: ["src/**/*.ts", "src/**/*.tsx", "src/**/*.mts", "src/**/*.cts"],
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(appDir, "src/check-esm.mts"),
    'import DefaultByte, { ByteCompanion, useByte, emitByteControl } from "byte-companion";\n' +
      'import { byteSound } from "byte-companion/sound";\n' +
      'export const ok = [DefaultByte, ByteCompanion, useByte, emitByteControl, byteSound];\n'
  );
  fs.writeFileSync(
    path.join(appDir, "src/check-cjs.cts"),
    'import byte = require("byte-companion");\n' +
      'import sound = require("byte-companion/sound");\n' +
      'export const ok = [byte.ByteCompanion, byte.useByte, byte.emitByteControl, sound.byteSound];\n'
  );

  // Multi-scenario consumer app covering zero-config, portal, theme, dockPosition, dockMode, tour, mute persistence
  fs.writeFileSync(
    path.join(appDir, "src/main.tsx"),
    `import React from "react";
import { createRoot } from "react-dom/client";
import { ByteCompanion, useByte } from "byte-companion";
import "byte-companion/styles.css";

function Controls() {
  const byte = useByte();
  return (
    <div data-no-byte="true" style={{ display: "flex", gap: 8, marginBottom: 24 }}>
      <button type="button" id="ctrl-say" onClick={() => byte.say("Hello from tgz!", { action: "wave" })}>Say</button>
      <button type="button" id="ctrl-mute" onClick={() => byte.toggleMute()}>Toggle Mute</button>
      <button type="button" id="ctrl-hide" onClick={() => byte.hide()}>Hide</button>
      <button type="button" id="ctrl-show" onClick={() => byte.show()}>Show</button>
      <button type="button" id="ctrl-sleep" onClick={() => byte.sleep()}>Sleep</button>
      <button type="button" id="ctrl-wake" onClick={() => byte.wake()}>Wake</button>
    </div>
  );
}

const mode = new URLSearchParams(window.location.search).get("mode") || "full";

function App() {
  if (mode === "zero") {
    return (
      <main style={{ padding: 40, minHeight: "100vh" }}>
        <article data-byte-say="Zero config card" style={{ padding: 24, border: "1px solid #ccc", borderRadius: 12 }}>
          Zero config card
        </article>
        <ByteCompanion />
      </main>
    );
  }
  if (mode === "portal") {
    return (
      <div id="trap-parent" style={{ transform: "translateZ(0)", overflow: "hidden", width: 300, height: 180, margin: 40, border: "1px solid #ccc" }}>
        <ByteCompanion portal theme="dark" dockPosition="bottom-right" dockMode="expanded" accentColor="#14b8a6" scale={1.25} />
      </div>
    );
  }
  if (mode === "mobile") {
    return (
      <main style={{ padding: 20, minHeight: "100vh" }}>
        <section style={{ padding: 20, border: "1px solid #ccc", borderRadius: 12 }}>Mobile card</section>
        <ByteCompanion dockMode="auto" theme="light" />
      </main>
    );
  }
  return (
    <main style={{ padding: 40, minHeight: "140vh" }}>
      <Controls />
      <section id="sec-intro" data-byte-say="Layer 1 inline say" style={{ padding: 24, border: "1px solid #d4d4d8", borderRadius: 12, marginBottom: 32 }}>Intro</section>
      <section id="sec-ctx" data-byte-context="special" style={{ padding: 24, border: "1px solid #d4d4d8", borderRadius: 12, marginBottom: 32 }}>Context</section>
      <div data-no-byte="true" id="excluded-zone" style={{ padding: 16 }}>Excluded</div>
      <ByteCompanion
        theme="dark"
        accentColor="#ec4899"
        scale={1.2}
        dockMode="expanded"
        dockPosition="bottom-right"
        contexts={[
          { id: "special", match: { sectionId: "sec-ctx" }, actions: ["wave"], messages: ["Matched rule!"] },
        ]}
        tour={{
          steps: [
            { label: "Intro", section: "#sec-intro", bubble: "Step one!", action: "wave" },
            { label: "Context", section: "#sec-ctx", bubble: "Step two!", action: "coding" },
          ],
          buttonLabel: "Start Tour",
        }}
        guide={{
          title: "Tour & Guide",
          links: [{ id: "docs", label: "Docs", href: "https://pulkitmundra.com/projects/byte-companion", external: true, icon: "book" }],
        }}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
`
  );

  // Install real dependencies from npm (offline preferred for speed)
  run("npm", ["install", "--prefer-offline", "--no-audit", "--no-fund"], appDir);
  // Confirm lucide-react was NOT pulled transitively
  assert.ok(
    !fs.existsSync(path.join(appDir, "node_modules/lucide-react")),
    "lucide-react must NOT be installed transitively in consumer node_modules"
  );
  // Verify strict NodeNext ESM + CJS types
  run(path.join(appDir, "node_modules/.bin/tsc"), ["--noEmit"], appDir);
  console.log("CONSUMER_TS_NODENEXT_CJS_ESM_OK");

  // Build real Vite bundle
  run("npm", ["run", "build"], appDir);
  console.log("CONSUMER_VITE_BUILD_OK");

  // 3. Serve built consumer app and run deterministic Playwright matrix
  const outDir = path.join(appDir, "dist");
  const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
  server = http.createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/favicon.ico") { res.writeHead(204); res.end(); return; }
    const fp = path.join(outDir, urlPath === "/" ? "index.html" : urlPath);
    if (!fp.startsWith(outDir) || !fs.existsSync(fp)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(fp)] || "application/octet-stream" });
    fs.createReadStream(fp).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;

  const { chromium } = await import("playwright");
  const launchOpts = { headless: true };
  if (process.env.PLAYWRIGHT_CHROME_PATH) launchOpts.executablePath = process.env.PLAYWRIGHT_CHROME_PATH;
  else if (fs.existsSync("/usr/bin/google-chrome")) launchOpts.executablePath = "/usr/bin/google-chrome";
  browser = await chromium.launch(launchOpts);

  async function openMode(mode, viewport = { width: 1280, height: 800 }) {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      locale: "en-US",
      timezoneId: "UTC",
    });
    const page = await context.newPage();
    await page.addInitScript(SEED_RANDOM_SCRIPT);
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`console.error: ${m.text()}`); });
    page.on("response", (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`); });
    await page.goto(`${baseUrl}?mode=${mode}`, { waitUntil: "networkidle" });
    return { context, page, errors };
  }

  // Case A: zero-config hides Ask button
  {
    const { context, page, errors } = await openMode("zero");
    await page.waitForSelector(".bc-stage", { timeout: 5000 });
    await page.click("button.bc-dock-btn-compact-trigger");
    await page.waitForSelector("button.bc-dock-btn", { timeout: 3000 });
    assert.equal(await page.locator("button.bc-dock-btn-ask").count(), 0, "Ask button must be hidden in zero-config mode");
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Case B: portal={true} mounts directly under document.body, bottom-right, dark, expanded, teal accent, scale 1.25
  {
    const { context, page, errors } = await openMode("portal");
    await page.waitForSelector(".bc-stage", { timeout: 5000 });
    const portalInfo = await page.evaluate(() => {
      const stage = document.querySelector(".bc-stage");
      const root = stage?.parentElement;
      const trap = document.getElementById("trap-parent");
      const dock = document.querySelector(".bc-dock");
      return {
        insideTrap: Boolean(trap && stage && trap.contains(stage)),
        parentIsBody: root?.parentElement === document.body,
        theme: root?.getAttribute("data-bc-theme"),
        dockIsRight: Boolean(dock?.classList.contains("bc-pos-right")),
        dockExpanded: !dock?.classList.contains("bc-dock-compact"),
        scale: root ? getComputedStyle(root).getPropertyValue("--bc-scale").trim() : "",
        accent: root ? getComputedStyle(root).getPropertyValue("--bc-accent").trim() : "",
      };
    });
    assert.equal(portalInfo.insideTrap, false);
    assert.equal(portalInfo.parentIsBody, true);
    assert.equal(portalInfo.theme, "dark");
    assert.equal(portalInfo.dockIsRight, true);
    assert.equal(portalInfo.dockExpanded, true);
    assert.equal(portalInfo.scale, "1.25");
    assert.equal(portalInfo.accent, "#14b8a6");
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Case C: mobile 390x844 dockMode="auto" starts compact & theme="light"
  {
    const { context, page, errors } = await openMode("mobile", { width: 390, height: 844 });
    await page.waitForSelector(".bc-dock.bc-dock-compact", { timeout: 5000 });
    const theme = await page.evaluate(() => document.querySelector("[data-bc-theme]")?.getAttribute("data-bc-theme"));
    assert.equal(theme, "light");
    assert.deepEqual(errors, []);
    await context.close();
  }

  // Case D: Full tour Start -> Next -> Done (aria-live="polite") + mute persistence across reload
  {
    const { context, page, errors } = await openMode("full");
    await page.waitForSelector(".bc-stage", { timeout: 5000 });
    await page.click("#ctrl-say");
    await page.waitForFunction(() => document.querySelector(".bc-bubble")?.textContent?.includes("Hello from tgz!"), { timeout: 4000 });

    // Start tour from Ask popover
    await page.click("button.bc-dock-btn-ask");
    await page.waitForSelector(".bc-popover", { timeout: 3000 });
    await page.getByRole("button", { name: /Start Tour/i }).click();
    await page.waitForSelector(".bc-tour-hud", { timeout: 4000 });
    assert.equal(await page.locator(".bc-tour-hud .bc-tour-label").getAttribute("aria-live"), "polite");
    await page.locator(".bc-tour-next-btn").click();
    await page.waitForFunction(() => document.querySelector(".bc-tour-hud")?.textContent?.includes("Done"), { timeout: 4000 });
    await page.locator(".bc-tour-next-btn").click();
    await page.waitForFunction(() => document.querySelectorAll(".bc-tour-hud").length === 0, { timeout: 4000 });

    // Mute persistence via useByte().toggleMute()
    await page.click("#ctrl-mute");
    assert.equal(await page.evaluate(() => localStorage.getItem("byte-companion:muted")), "1");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector(".bc-dock", { timeout: 5000 });
    assert.equal(await page.evaluate(() => localStorage.getItem("byte-companion:muted")), "1");
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log("TARBALL_CONSUMER_ALL_SCENARIOS_PASSED");
} finally {
  if (browser) await browser.close();
  if (server) server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
