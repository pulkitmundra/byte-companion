# Changelog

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
