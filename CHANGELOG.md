# Changelog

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
