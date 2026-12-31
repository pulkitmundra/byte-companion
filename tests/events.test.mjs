import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_EVENT_NAMES,
  DEFAULT_STORAGE_KEYS,
  createByteSoundEngine,
  createConveyorState,
  resolveEventNames,
  resolveStorageKeys,
} from "../dist/index.js";

test("event and storage resolvers merge overrides cleanly without mutating defaults", () => {
  const events = resolveEventNames({ reaction: "custom:react" });
  assert.equal(events.reaction, "custom:react");
  assert.equal(events.visibility, DEFAULT_EVENT_NAMES.visibility);
  assert.equal(DEFAULT_EVENT_NAMES.reaction, "byte-companion:reaction");

  const storage = resolveStorageKeys({ muted: "my-muted-key" });
  assert.equal(storage.muted, "my-muted-key");
  assert.equal(storage.hidden, DEFAULT_STORAGE_KEYS.hidden);
  assert.equal(DEFAULT_STORAGE_KEYS.muted, "byte-companion:muted");
});

test("createByteSoundEngine respects custom mutedStorageKey", () => {
  const engine = createByteSoundEngine({ mutedStorageKey: "custom-sfx-muted" });
  assert.equal(engine.getMutedStorageKey(), "custom-sfx-muted");
  engine.configure({ mutedStorageKey: "byte-sfx-muted" });
  assert.equal(engine.getMutedStorageKey(), "byte-sfx-muted");
});

test("createConveyorState returns clean idle initial state", () => {
  const c = createConveyorState();
  assert.equal(c.element, null);
  assert.equal(c.beltVx, 0);
  assert.equal(c.isDragging, false);
  assert.equal(c.isInertia, false);
});

test("built JS bundles include 'use client' banner and registry JSON points to existing files", () => {
  const distIndex = fs.readFileSync(path.resolve(process.cwd(), "dist/index.js"), "utf8");
  assert.ok(distIndex.startsWith('"use client";'), "dist/index.js must start with use client");
  const distSoundJs = fs.readFileSync(path.resolve(process.cwd(), "dist/sound.js"), "utf8");
  assert.ok(!distSoundJs.startsWith('"use client";'), "dist/sound.js should not have use client");
  const distSoundCjs = fs.readFileSync(path.resolve(process.cwd(), "dist/sound.cjs"), "utf8");
  assert.ok(!distSoundCjs.startsWith('"use client";'), "dist/sound.cjs should not have use client");
  assert.ok(
    fs.existsSync(path.resolve(process.cwd(), "dist/styles.css")),
    "dist/styles.css must exist"
  );

  const registry = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "registry/byte-companion.json"), "utf8")
  );
  assert.equal(registry.name, "byte-companion");
  assert.equal(registry.type, "registry:component");
  assert.deepEqual(registry.dependencies, []);
  for (const file of registry.files) {
    assert.ok(
      fs.existsSync(path.resolve(process.cwd(), file.path)),
      `Registry file missing: ${file.path}`
    );
  }

  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.exports["."].import.types, "./dist/index.d.ts");
  assert.equal(pkg.exports["."].require.types, "./dist/index.d.cts");
  assert.equal(pkg.exports["./sound"].import.types, "./dist/sound.d.ts");
  assert.equal(pkg.exports["./sound"].require.types, "./dist/sound.d.cts");
  assert.ok(fs.existsSync(path.resolve(process.cwd(), "dist/index.d.cts")));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), "dist/sound.d.cts")));
});

test("useByte and emitByteControl are exported with control default event name", async () => {
  const mod = await import("../dist/index.js");
  assert.equal(typeof mod.useByte, "function");
  assert.equal(typeof mod.emitByteControl, "function");
  assert.equal(mod.DEFAULT_EVENT_NAMES.control, "byte-companion:control");
  const resolved = mod.resolveEventNames({ reaction: "custom:react" });
  assert.equal(resolved.control, "byte-companion:control");
});
