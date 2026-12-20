# byte-companion

A playful, physics-driven interactive SVG mascot companion for React and Next.js websites.

Byte walks across your cards and sections, rides conveyor belts, uses a jetpack, grapples with a Batman hook, drops ladders, plants little gifts (sprouts, rubber ducks, ramen cups, coffee mugs, AI cores), plays subtle Web Audio SFX on interactions, and shows personalized speech bubbles on different blocks of your site.

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-pulkitmundra.com-6366f1)](https://pulkitmundra.com/projects/byte-companion)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/pulkitmundra)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-%E2%9D%A4-ea4aaa?logo=github-sponsors&logoColor=white)](https://github.com/sponsors/pulkitmundra)

## Features

- **Zero Next.js dependency:** Works in React 18/19, Next.js App Router, Vite, Remix, and Astro.
- **No Tailwind required:** Ships static, CSP-safe scoped CSS (`byte-companion/styles.css`) with CSS custom properties (`--bc-*`) supporting `.dark`, `[data-theme="dark"]`, and `prefers-color-scheme: dark`.
- **Full physics & tricks:** Walking, jumping, parachute gliding, jetpack flights, Batman grapple hooks, ladders, hoverboard, drag-and-fling with bounce, double-click summoning, and fetchable dropped props.
- **4-layer personalized block messages:** Configure per-block quips using simple HTML `data-byte-say` attributes, explicit `data-byte-context` IDs, declarative `contexts` rules, or zero-config defaults.
- **Optional Guided Tour & Ask Popover:** Automatically hides the `Ask` button when neither `tour` nor `guide` is configured.
- **Optional Web Audio SFX:** Synthesized interaction-only sound effects (zero MP3 downloads), persisted mute toggle, and configurable storage key.
- **Accessible & respectful:** Respects `prefers-reduced-motion`, supports Escape close and focus restoration on dialogs, includes `aria-live="polite"` on tour controls, and lets visitors sleep or hide Byte persistently.

## Install

```bash
npm install byte-companion lucide-react
```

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
      onNavigate={(href, opts) => (opts?.replace ? router.replace(href) : router.push(href))}
    />
  );
}
```

## Personalized Messages on Different Blocks

Priority order when Byte lands on a ledge:

1. **`data-byte-say`** directly on an element (inline, zero JS)
2. **`data-byte-context="<id>"`** matched against `contexts`
3. **`contexts` rules** matched in order (`selector`, `sectionId`, `textIncludes`, `pathnamePrefix`)
4. **Built-in generic developer defaults**

### Layer 1: HTML Data Attributes (Works in JSX, MDX, and Plain HTML)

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

Supported attributes: `data-byte-ledge`, `data-byte-say`, `data-byte-action`, `data-byte-context`, `data-byte-perch`, `data-byte-perch-ratio`, `data-byte-summon-zone="full"`, and `data-no-byte`.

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
    },
    {
      id: "rust-cards",
      match: { textIncludes: ["rust", "cargo"] },
      actions: ["coding"],
      messages: ["Blazingly fast!", "Zero GC pauses"],
      plantTypes: ["ai_core"],
    },
  ]}
/>
```

### Layer 3: Guided Tour, Ask Popover & System Messages

```tsx
<ByteCompanion
  name="Byte"
  quietRoutes={(path) => path.startsWith("/docs/")}
  tour={{
    buttonLabel: "Take a quick tour",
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

When you omit both `tour` and `guide`, the `Ask` button automatically hides so the dock stays minimal. Pass `showAttribution={false}` to hide the subtle `Byte by Pulkit Mundra` footer link inside the opened `Ask` popover.

### Theming via CSS Variables

Override any `--bc-*` custom property on `:root` or a parent container:

```css
:root {
  --bc-accent: #10b981;
  --bc-accent-border: rgba(16, 185, 129, 0.45);
  --bc-z-index: 60;
}
```

### Trigger Reactions Programmatically

```ts
import { emitByteReaction, emitByteTranslucency } from "byte-companion";

emitByteReaction({
  action: "backflip",
  bubble: "Tests passed!",
  sourceEl: document.querySelector("#my-card"),
});
```

## Author & Support

Built by **Pulkit Mundra** ([pulkitmundra.com](https://pulkitmundra.com)).

If Byte made your site more fun, consider [buying me a coffee](https://buymeacoffee.com/pulkitmundra) or [sponsoring on GitHub](https://github.com/sponsors/pulkitmundra).

## License

[MIT](./LICENSE)
