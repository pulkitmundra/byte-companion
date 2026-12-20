import React from "react";
import { createRoot } from "react-dom/client";
import { ByteCompanion } from "byte-companion";
import "byte-companion/styles.css";

function App() {
  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        maxWidth: 720,
        margin: "48px auto",
        padding: "0 20px 120px",
        lineHeight: 1.6,
      }}
    >
      <h1>byte-companion (Zero Tailwind)</h1>
      <p>Double-click any card below to summon Byte, or tap him for tricks.</p>

      <article
        data-byte-say="Built with Rust & WebAssembly!"
        data-byte-action="coding"
        style={{
          marginTop: 48,
          padding: 24,
          border: "1px solid #d4d4d8",
          borderRadius: 16,
        }}
      >
        <h2>Inline data-byte-say Card</h2>
        <p>Zero config needed - Byte reads the HTML attribute directly.</p>
      </article>

      <section
        id="pricing"
        data-byte-context="pricing"
        style={{
          marginTop: 48,
          padding: 24,
          border: "1px solid #d4d4d8",
          borderRadius: 16,
        }}
      >
        <h2>Context Rule Card</h2>
        <p>Matched via data-byte-context=&quot;pricing&quot;.</p>
      </section>

      <div data-no-byte="true" style={{ marginTop: 32 }}>
        <button type="button" style={{ padding: "8px 16px" }}>
          Protected Button (data-no-byte)
        </button>
      </div>

      <ByteCompanion
        contexts={[
          {
            id: "pricing",
            match: { sectionId: "pricing" },
            actions: ["coffee_sip", "wave"],
            messages: ["MIT licensed & free!", "No credit card needed"],
          },
        ]}
        guide={{
          title: "Explore this demo",
          links: [
            {
              id: "repo",
              label: "View on GitHub",
              href: "https://github.com/pulkitmundra/byte-companion",
              external: true,
              icon: "book",
            },
          ],
        }}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
