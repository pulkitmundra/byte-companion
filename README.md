# byte-companion

A playful, physics-driven interactive SVG mascot companion for React and Next.js websites.

Byte walks across your cards and sections, rides scrolling conveyor belts, uses a jetpack, grapples with a Batman hook, drops ladders, plants little gifts (`sprout`, `duck`, `ramen_cup`, `coffee`, `ai_core`), plays subtle synthesized Web Audio SFX on interactions, and shows personalized speech bubbles on different blocks of your site.

[![npm version](https://img.shields.io/npm/v/byte-companion?color=cb3837&logo=npm)](https://www.npmjs.com/package/byte-companion)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-pulkitmundra.com-6366f1)](https://pulkitmundra.com/projects/byte-companion)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/pulkitmundra)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-%E2%9D%A4-ea4aaa?logo=github-sponsors&logoColor=white)](https://github.com/sponsors/pulkitmundra)

[![byte-companion demo on pulkitmundra.com](https://raw.githubusercontent.com/pulkitmundra/byte-companion/master/assets/demo.gif)](https://raw.githubusercontent.com/pulkitmundra/byte-companion/master/assets/demo.mp4)

*Click the preview for the smooth [1280x720 24 fps MP4](https://raw.githubusercontent.com/pulkitmundra/byte-companion/master/assets/demo.mp4), try Byte live on [pulkitmundra.com/projects/byte-companion](https://pulkitmundra.com/projects/byte-companion), or open the [StackBlitz playground](https://stackblitz.com/github/pulkitmundra/byte-companion/tree/master/examples/minimal-vite).*

## Features

- **Zero Next.js dependency:** Works in React 18/19, Next.js App Router, Vite, Remix, and Astro.
- **No Tailwind required:** Ships static, CSP-safe scoped CSS (`byte-companion/styles.css`) with CSS custom properties (`--bc-*`) supporting `.dark`, `[data-theme="dark"]`, and `prefers-color-scheme: dark`.
- **Full physics & tricks:** Walking, jumping, parachute gliding, jetpack flights, Batman grapple hooks, ladders, hoverboard, drag-and-fling with wall/ceiling/ledge bounces, double-click summoning, and fetchable dropped props.
- **4-layer personalized block messages:** Configure per-block quips with HTML `data-byte-say` attributes, explicit `data-byte-context` IDs, declarative `contexts` rules, or built-in defaults.
- **Optional Guided Tour & Ask Popover:** Automatically hides the `Ask` button when neither `tour` nor `guide` is configured.
- **Optional Web Audio SFX:** Synthesized interaction-only sound effects (zero MP3 downloads), persisted mute toggle, and configurable storage key.
- **Accessible & respectful:** Respects `prefers-reduced-motion`, supports `Escape` close and focus restoration on dialogs, includes `aria-live="polite"` on tour controls, and lets visitors sleep or hide Byte persistently.

## What Visitors Can Do

- **Tap Byte** to trigger a random trick (backflip, ramen, music, camera, workout, espresso, prop plant, coding, or batarang).
- **Drag & fling Byte** anywhere on the viewport with live parabolic aim dots, wall/ceiling ricochet, and ledge bounces.
- **Double-click** near the top edge of any valid card (or anywhere inside `[data-byte-ledge]` / `[data-byte-summon-zone="full"]`) to summon Byte there.
- **Click dropped props** to kick them across the screen so Byte chases and recovers them.
- **Use the dock pill** to trigger a trick, open the `Ask` guide/tour (when configured), put Byte into **Sleep** (Focus Mode), toggle **SFX mute**, or **Hide** Byte (persisted in `localStorage`).
- **Press `Escape`** to close the `Ask` popover and restore focus.

## Install

```bash
npm install byte-companion
```

Zero runtime dependencies (peer dependencies: `react >= 18`, `react-dom >= 18`).

## Quick Start (Zero Config)

```tsx
import { ByteCompanion } from "byte-companion";
import "byte-companion/styles.css";

export default function App() {
  return (
    <main>
      <section data-byte-ledge="true">Hello world!</section>
      <ByteCompanion />
    </main>
  );
}
```

### Next.js App Router

Wrap `<ByteCompanion />` in a `"use client"` component loaded with `ssr: false`:

```tsx
"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import "byte-companion/styles.css";

const ByteCompanion = dynamic(() => import("byte-companion"), { ssr: false });

export default function CompanionWrapper() {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <ByteCompanion
      pathname={pathname}
      onNavigate={(href, opts) =>
        opts?.replace ? router.replace(href) : router.push(href)
      }
    />
  );
}
```

## Personalized Messages on Different Blocks

Priority order when Byte lands on a ledge:

1. **`data-byte-say`** directly on an element (inline, zero JS)
2. **`data-byte-context="<id>"`** matched against `contexts`
3. **`contexts` rules** matched in order (`selector`, `sectionId`, `textIncludes`, `pathnamePrefix`)
4. **`fallbackMessages`** (defaults to generic developer quips)

### Layer 1: HTML Data Attributes (JSX, MDX, or Plain HTML)

```tsx
<article data-byte-say="Built with Rust & OpenGL!" data-byte-action="coding">
  My Project Card
</article>

<section data-byte-context="pricing">
  Pricing Plans
</section>

{/* Prevent Byte from covering critical buttons or nav bars */}
<div data-no-byte="true">
  <button>Sign Up</button>
</div>
```

### Complete `data-*` Attribute Reference

| Attribute | Value / Example | Effect |
| --- | --- | --- |
| `data-byte-ledge` | `"true"` or `"marquee"` | Marks an element as a walkable ledge (`"marquee"` enables conveyor-belt behavior when `conveyor` is passed). |
| `data-byte-say` | `"Built with Rust!"` | Inline speech bubble shown when Byte idles on this block (highest priority, auto-discovered as a ledge). |
| `data-byte-action` | `"coding"` | Optional action paired with `data-byte-say` (see valid `ByteAction` values below). |
| `data-byte-context` | `"pricing"` | Matches a rule `id` inside your `contexts` array (auto-discovered as a ledge). |
| `data-byte-perch` | `"primary"` | Default preferred landing perch on initial mount (matches `landingPerch.preferredSelector`). |
| `data-byte-perch-ratio` | `"0.08"` to `"0.92"` | Horizontal landing position ratio along the perch width. |
| `data-byte-summon-zone` | `"full"` | Lets double-click anywhere inside the card summon Byte (not just the top `130px`). |
| `data-no-byte` | `"true"` | Forbids Byte from landing on or treating descendants as ledges. |

### Valid Actions & Plant Types

- **`ByteAction` (26):** `"walk"`, `"idle"`, `"jump_prep"`, `"jump"`, `"freefall"`, `"glide"`, `"air_glide"`, `"jetpack"`, `"batman_grapple"`, `"grapple_hang"`, `"air_hover"`, `"ladder"`, `"dragging"`, `"ramen"`, `"music"`, `"coding"`, `"camera"`, `"workout"`, `"coffee_sip"`, `"wave"`, `"backflip"`, `"sleep"`, `"planting"`, `"heart"`, `"paper_plane"`, `"batarang"`.
- **`ByteReactionAction` (programmatic events, 9):** `"coding"`, `"camera"`, `"music"`, `"ramen"`, `"workout"`, `"coffee_sip"`, `"wave"`, `"backflip"`, `"heart"`.
- **`BytePlantType` (5):** `"sprout"`, `"duck"`, `"ramen_cup"`, `"coffee"`, `"ai_core"`.

### Layer 2: Declarative `contexts` Prop

```tsx
<ByteCompanion
  contexts={[
    {
      id: "pricing",
      match: { sectionId: "pricing" },
      actions: ["coffee_sip", "wave"],
      messages: ["Free tier included!", "No credit card needed"],
      chance: 0.85,
      actionDuration: 3.0,
      bubbleDuration: 2.6,
    },
    {
      id: "rust-cards",
      match: { textIncludes: ["rust", "cargo"] },
      actions: ["coding", "backflip"],
      messages: ["Blazingly fast!", "Zero GC pauses"],
      backflipChance: 0.3,
      actionDurations: { backflip: 0.75, coding: 3.2 },
      plantTypes: ["ai_core"],
      plantChance: 0.6,
    },
  ]}
/>
```

When a rule specifies `selector` and `textIncludes`, `textIncludes` is checked against the element matched by `selector` (via `el.matches(selector)` or `el.closest(selector)`), making child divider rows work seamlessly.

### Layer 3: Guided Tour, Ask Popover & System Messages

```tsx
<ByteCompanion
  name="Byte"
  quietRoutes={(path) => path.startsWith("/docs/")}
  tour={{
    buttonLabel: "Take a quick tour",
    dwellMs: 2750,
    homePath: "/",
    steps: [
      { label: "Intro", section: "#hero", bubble: "Welcome!", action: "wave" },
      { label: "Features", section: "#features", bubble: "Look at these!", action: "coding" },
    ],
  }}
  guide={{
    title: "Explore this site",
    links: [
      { id: "github", label: "GitHub", href: "https://github.com/you", external: true },
      { id: "contact", label: "Say Hi", href: "/#contact", variant: "primary", icon: "send" },
    ],
  }}
  showAttribution={true}
/>
```

When you omit both `tour` and `guide`, the `Ask` button automatically hides (and the attribution link is not rendered). Pass `showAttribution={false}` to hide the subtle `Byte by Pulkit Mundra` footer link inside the opened `Ask` popover.

## Props Reference

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | `"Byte"` | Accessible name used in labels and greeting bubble. |
| `pathname` | `string` | `window.location.pathname` | Current route pathname for SPA/Next.js routers. |
| `onNavigate` | `(href, opts?) => void` | `window.location` | Router callback for guide links and tours. |
| `platformSelector` | `string` | `DEFAULT_PLATFORM_SELECTOR` | Walkable ledge selector (auto-appends `[data-byte-say]` and `[data-byte-context]`). |
| `excludeSelector` | `string` | `undefined` | Extra forbidden selectors merged with `header, [role='dialog'], [data-no-byte]`. |
| `conveyor` | `ByteConveyorState \| null` | `null` | Shared marquee state created with `createConveyorState()`. |
| `quietRoutes` | `string[] \| ((path) => boolean)` | `undefined` | Routes where Byte enters quiet reading sleep mode. |
| `contexts` | `ByteContextRule[]` | `DEFAULT_CONTEXT_RULES` | Ordered block-level message/action rules. |
| `fallbackMessages` | `ByteContextRule` | `DEFAULT_FALLBACK_RULE` | Fallback rule when no context matches. |
| `tour` | `ByteTourConfig` | `undefined` | Guided tour steps and labels (hidden when omitted). |
| `guide` | `ByteGuideConfig` | `undefined` | `Ask` popover summary and action links. |
| `messages` | `Partial<ByteSystemMessages>` | `DEFAULT_SYSTEM_MESSAGES` | Override built-in physics, trick, and belt strings. |
| `landingPerch` | `ByteLandingPerchConfig` | `undefined` | Custom initial landing perch selectors and ratios. |
| `eventNames` | `Partial<ByteEventNames>` | `DEFAULT_EVENT_NAMES` | Custom window event names (`byte-companion:*` by default). |
| `storageKeys` | `Partial<ByteStorageKeys>` | `DEFAULT_STORAGE_KEYS` | Custom `localStorage` / `sessionStorage` keys. |
| `dockPosition` | `"bottom-left" \| "bottom-right"` | `"bottom-left"` | Corner placement for the dock pill, popover, and tour HUD. |
| `dockMode` | `"compact" \| "auto" \| "expanded"` | `"compact"` | `"compact"` starts as a `40x40` circle on desktop and mobile (expands on click, collapses on close/Escape/outside click/`6s` idle). `"auto"` compacts only on `<640px`. `"expanded"` keeps the full pill visible. |
| `autoDetectLedges` | `boolean` | `true` | Falls back to semantic tags (`article`, `figure`, `dl`, `pre`, `blockquote`, `[role='region']`) and a bounded visual-card scan when explicit selectors find fewer than 2 non-`footer` ledges. |
| `theme` | `"auto" \| "light" \| "dark"` | `"auto"` | Overrides OS `prefers-color-scheme` and ancestor theme classes for Byte's dock, popover, and bubbles. |
| `dockOffsetBottom` | `number \| { mobile?: number; desktop?: number }` | `{ mobile: 16, desktop: 20 }` | Bottom clearance (in px) applied to the dock, `Ask` popover, tour HUD, and sleep perch (useful above mobile sticky CTAs or cookie bars). |
| `portal` | `boolean` | `false` | Renders Byte into `document.body` via `createPortal` to escape ancestor `transform` or stacking-context traps. |
| `showAttribution` | `boolean` | `true` | Shows subtle `Byte by Pulkit Mundra` link inside opened `Ask` popover only. |
| `attributionUrl` | `string` | `DEFAULT_ATTRIBUTION_URL` | Target URL for the attribution link. |
| `defaultMuted` | `boolean` | `false` | Initial SFX mute state when nothing is stored yet. |
| `skipOnBots` | `boolean` | `false` | Skips mounting/animation on common crawler user agents. |
| `modalBackDismiss` | `ByteModalBackDismiss` | `undefined` | Optional history back-button dismiss hook for the `Ask` popover. Keep presence stable across renders. |
| `onMounted` / `onVisibilityChange` / `onTourActiveChange` | callbacks | default event emitters | Lifecycle hooks to sync host app state. |
| `hasIntroPlayed` / `isIntroHandedOff` / `getPersistedHidden` | getters | defaults | Optional hooks for custom splash handoff and persistence. |
| `className` | `string` | `""` | Added to the root wrapper for scoping `--bc-*` overrides. |

### Default Selectors & Exclusions

- **`DEFAULT_PLATFORM_SELECTOR`:** `[data-byte-ledge], [data-byte-say], [data-byte-context], .surface-card, footer`
- **`DEFAULT_SEMANTIC_PLATFORM_SELECTOR`:** `article, figure, fieldset, dl, pre, blockquote, [role='region']` (used when `autoDetectLedges` falls back to Tier 2)
- **`DEFAULT_EXCLUDE_SELECTOR`:** `header, [role='dialog'], [data-no-byte]` (plus `input`, `textarea`, `select`, `label`, plain `a` without card attributes/size, plain `button`, fixed/sticky overlays for auto-detected ledges, and `video`/`audio`/`canvas`/`[contenteditable='true']` for double-click summon).
- **Known limitations:** Standard `document.querySelectorAll` discovery does not pierce Shadow DOM roots or cross-origin `<iframe>` documents.

## Theming via CSS Variables

Override any `--bc-*` custom property on `:root` or a parent wrapper. The stage sits at `--bc-stage-z-index: 30` (below typical `z-40` sticky navbars), while the dock, popover, and tour HUD sit at `--bc-z-index: 50`.

```css
:root {
  --bc-accent: #10b981;
  --bc-accent-text: #047857;
  --bc-accent-border: rgba(16, 185, 129, 0.45);
  --bc-stage-z-index: 30;
  --bc-z-index: 50;
}
```

Key variables in `byte-companion/styles.css`: `--bc-bg`, `--bc-bg-soft`, `--bc-bg-dock`, `--bc-fg`, `--bc-fg-muted`, `--bc-fg-subtle`, `--bc-fg-soft`, `--bc-border`, `--bc-border-soft`, `--bc-surface`, `--bc-surface-hover`, `--bc-accent`, `--bc-accent-hover`, `--bc-accent-soft`, `--bc-accent-soft-hover`, `--bc-accent-border`, `--bc-accent-text`, `--bc-emerald`, `--bc-sky`, `--bc-rose`, `--bc-shadow-color`, `--bc-dust-color`, `--bc-stage-z-index`, `--bc-z-index`, `--bc-font-sans`, `--bc-font-mono`.

## Programmatic Events, Conveyor & Sound Helpers

### Trigger Reactions or Translucency

```ts
import {
  emitByteReaction,
  emitByteTranslucency,
  DEFAULT_EVENT_NAMES,
  DEFAULT_STORAGE_KEYS,
} from "byte-companion";

emitByteReaction({
  action: "backflip",
  bubble: "Tests passed!",
  duration: 2.5,
  sourceEl: document.querySelector("#my-card"),
});

emitByteTranslucency({
  alpha: 0.4,
  active: true,
  sourceEl: document.querySelector("#my-player"),
});
```

Default event names (`DEFAULT_EVENT_NAMES`): `byte-companion:reaction`, `byte-companion:translucency`, `byte-companion:visibility`, `byte-companion:intro-done`, `byte-companion:mounted`, `byte-companion:portrait-dip`.

Default storage keys (`DEFAULT_STORAGE_KEYS`): `byte-companion:hidden`, `byte-companion:muted`, `byte-companion:intro-seen`.

### Conveyor Belt / Marquee Physics

```ts
import { createConveyorState, ByteCompanion } from "byte-companion";

const conveyor = createConveyorState();
// Keep conveyor.element pointing at your [data-byte-ledge="marquee"] DOM node
// and update conveyor.beltVx (px/s) and conveyor.screenTravelPx each frame.

<ByteCompanion conveyor={conveyor} />;
```

### Standalone Sound Engine (`byte-companion/sound`)

```ts
import { byteSound, createByteSoundEngine } from "byte-companion/sound";

byteSound.configure({ mutedStorageKey: "my-site:sfx-muted" });
byteSound.unlock();
byteSound.playTapTrick("backflip");

// Or create an isolated instance:
const sfx = createByteSoundEngine({ mutedStorageKey: "other-widget:muted" });
```

## Imperative Control (`useByte`) & Visual Props

```tsx
import { ByteCompanion, useByte } from "byte-companion";

function CopyButton() {
  const byte = useByte();
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText("hello");
        byte.say("Copied!", { action: "wave" });
      }}
    >
      Copy
    </button>
  );
}

// Theme, brand accent color (any CSS color), and sprite scale (0.5 - 2.0):
<ByteCompanion theme="dark" accentColor="#ec4899" scale={1.15} />;
```

`useByte()` returns `{ enabled, say, perform, react, trick, sleep, wake, hide, show, setMuted, toggleMute }`. `say()` / `perform()` speak while Byte is awake (call `wake()` first if sleeping); `wake()`, `show()`, and `trick()` also restore Byte from a hidden state.

## Notes & Gotchas

- **SEO / Lighthouse:** Pass `skipOnBots={true}` or lazy-load `<ByteCompanion />` after the first user interaction (scroll/pointer/keydown) if you want zero initial JS cost on first paint.
- **`modalBackDismiss`:** If you pass `modalBackDismiss`, keep it defined or undefined consistently across renders (do not toggle it dynamically, as it invokes the provided React hook inside the component).
- **`shadcn` registry file:** `registry/byte-companion.json` is included in the GitHub repository for direct component source installs (not bundled inside the npm `dist/` tarball).
- **Example app:** See [`examples/minimal-vite/`](./examples/minimal-vite) for a complete standalone non-Tailwind React + Vite setup.

## Author & Support

Built by **Pulkit Mundra** ([pulkitmundra.com](https://pulkitmundra.com)).

If Byte made your site more fun, please consider starring the repo, [buying me a coffee](https://buymeacoffee.com/pulkitmundra), or [sponsoring on GitHub](https://github.com/sponsors/pulkitmundra).

## License

[MIT](./LICENSE). Inline UI icons in `src/icons.tsx` are derived from [Lucide Icons](https://lucide.dev/) (ISC License).
