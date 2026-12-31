# Changelog

## 1.2.0 - 2026-12-31

### Added
- **`useByte()` React hook & `emitByteControl()` (`src/useByte.ts`, `src/events.ts`, `src/ByteCompanion.tsx`):** One-line imperative control for `say`, `perform`, `react`, `trick`, `sleep`, `wake`, `hide`, `show`, `setMuted`, `toggleMute`, and reactive `enabled` state (works across hidden and sleeping states via the new `byte-companion:control` event).
- **`accentColor` and `scale` props (`src/types.ts`, `src/styles.css`, `src/ByteCompanion.tsx`):** Pass any CSS color to `accentColor` to tint `--bc-accent*` tokens via `color-mix(in srgb, ...)`, and pass `scale` (`0.5` - `2.0`, default `1`) to resize Byte anchored at his feet with scaled speech bubble clearance.
- **Packaging & E2E verification in CI (`.github/workflows/ci.yml`, `tests/e2e/smoke.mjs`):** Added `publint`, `@arethetypeswrong/cli` (`attw --pack .`), `examples/minimal-vite` build verification, and a Playwright Chromium smoke test.

### Changed
- **Zero runtime dependencies (`src/icons.tsx`, `src/ByteCompanion.tsx`, `package.json`, `registry/byte-companion.json`, `examples/minimal-vite/package.json`):** Replaced the 11 `lucide-react` UI icon imports with inline ISC-derived SVG components and removed the unbounded `lucide-react` runtime dependency.
- **Strict ESM/CJS TypeScript exports (`package.json`):** Mapped `exports["."]` and `exports["./sound"]` to separate `*.d.ts` (`import`) and `*.d.cts` (`require`) type definitions for strict `NodeNext` / `node16` consumers.
- **Removed `"use client"` from pure `sound` helper (`src/sound.ts`, `package.json`):** Eliminates Rollup/tsup ignored-directive warnings on `dist/sound.js` and `dist/sound.cjs`.

## 1.1.0 - 2026-12-21

### Added
- Tiered zero-config ledge discovery (`autoDetectLedges`, default `true`): keeps explicit selectors (Tier 1) first with zero `getComputedStyle` overhead, falls back to semantic elements (Tier 2: `article`, `figure`, `fieldset`, `dl`, `pre`, `blockquote`, `[role='region']`), then runs a bounded visual-card scan inside `main` (Tier 3, max 600 nodes / depth 6) when fewer than 2 non-`footer` ledges exist.
- `theme?: "auto" | "light" | "dark"` prop (`data-bc-theme`) to prevent OS dark mode from bleeding onto light-only sites (or vice versa).
- `dockOffsetBottom?: number | { mobile?: number; desktop?: number }` prop backed by `--bc-dock-bottom` and `--bc-dock-bottom-desktop`, lifting the dock, `Ask` popover, tour HUD, and sleep perch together cleanly above mobile sticky bars or cookie banners.
- Opt-in `portal?: boolean` prop (default `false`) to render Byte into `document.body` when wrapped inside transformed or isolated stacking contexts.
- Debounced `250ms` `childList` `MutationObserver` (ignoring Byte's own DOM) and immediate cache refresh on `pathname` changes so tabs, accordions, and lazy-loaded sections become walkable immediately.

### Fixed
- Filtered out hidden, `opacity: 0`, `aria-hidden`, clipped, and `position: fixed | sticky` ancestors when selecting auto-detected ledges so Byte avoids floating overlays and invisible tab cards.
- Excluded `video`, `audio`, `canvas`, and `[contenteditable='true']` elements from double-click summoning.
- Fixed sleep perch alignment across all 5 sleep paths (auto-sleep, mount quiet/reduced-motion, manual Sleep, `rAF` focus sleep, and hidden Wake button) for `bottom-right` corners and lifted docks.
- Preferred inner auto-detected cards over slightly taller non-explicit wrapper containers during ledge deduplication.
- Supported `<article>` and `[data-byte-context]` ancestors during keyword rule matching in `resolvePlatformContext`.

## 1.0.1 - 2026-12-21

### Changed
- Default dock mode is now `"compact"` on both desktop and mobile: Byte renders a `40x40` circular button that expands into the full control pill on click and collapses via the `X` button, `Escape`, outside click, Sleep/Hide, or after `6s` of inactivity.
- Added `dockMode?: "compact" | "auto" | "expanded"` prop to opt into mobile-only (`"auto"`) or always-expanded (`"expanded"`) pill layouts.
- Updated sleep perch positioning to align above the compact circular dock in either `bottom-left` or `bottom-right` corner.
- Added `assets/demo.gif` and `assets/demo.mp4` preview media to `README.md` (excluded from npm tarball).

## 1.0.0 - 2026-12-20

### Added
- Initial MIT open-source extraction of Byte from [pulkitmundra.com](https://pulkitmundra.com).
- Framework-agnostic React 18/19 `<ByteCompanion />` component with zero `next/navigation` dependency.
- 4-layer personalized block messaging (`data-byte-say` / `data-byte-action`, `data-byte-context`, declarative `contexts` rules, and generic developer defaults).
- Internal `bubbleTag` tracking so custom `messages` overrides never break conveyor physics.
- Generic `landingPerch` config and `data-byte-perch` attributes.
- Unified ledge validation (`isValidLedgeElement`) and `[data-byte-say]` / `[data-byte-context]` auto-discovery.
- Static CSP-safe scoped stylesheet (`byte-companion/styles.css`) with CSS custom properties (`--bc-*`) and dark-mode support.
- `useId()`-prefixed SVG `<defs>` gradient IDs to prevent DOM ID collisions.
- Parameterized `byte-companion/sound` Web Audio synth engine (`createByteSoundEngine`, `configure({ mutedStorageKey })`).
- Configurable event names, storage keys, optional conveyor state hook, optional `modalBackDismiss` bridge, and lifecycle callbacks.
- `shadcn` registry manifest (`registry/byte-companion.json`).
