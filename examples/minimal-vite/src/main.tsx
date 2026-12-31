import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ByteCompanion, useByte } from "byte-companion";
import "byte-companion/styles.css";

function Controls() {
  const byte = useByte();
  const [status, setStatus] = useState("ready");

  return (
    <section
      data-no-byte="true"
      style={{
        marginTop: 28,
        padding: 16,
        border: "1px dashed #a1a1aa",
        borderRadius: 12,
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        alignItems: "center",
      }}
    >
      <strong style={{ width: "100%", fontSize: 13 }}>
        useByte() Controls (enabled: {String(byte.enabled)}, last: {status})
      </strong>
      <button
        type="button"
        id="btn-byte-say"
        onClick={() => {
          byte.say("Copied to clipboard!", { action: "wave" });
          setStatus("say");
        }}
      >
        Say
      </button>
      <button
        type="button"
        id="btn-byte-trick"
        onClick={() => {
          byte.trick();
          setStatus("trick");
        }}
      >
        Trick
      </button>
      <button
        type="button"
        id="btn-byte-sleep"
        onClick={() => {
          byte.sleep();
          setStatus("sleep");
        }}
      >
        Sleep
      </button>
      <button
        type="button"
        id="btn-byte-wake"
        onClick={() => {
          byte.wake();
          setStatus("wake");
        }}
      >
        Wake
      </button>
      <button
        type="button"
        id="btn-byte-hide"
        onClick={() => {
          byte.hide();
          setStatus("hide");
        }}
      >
        Hide
      </button>
      <button
        type="button"
        id="btn-byte-show"
        onClick={() => {
          byte.show();
          setStatus("show");
        }}
      >
        Show
      </button>
    </section>
  );
}

function App() {
  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        maxWidth: 720,
        margin: "48px auto",
        padding: "0 20px 140px",
        lineHeight: 1.6,
      }}
    >
      <h1>byte-companion (Zero Dependencies, Zero Tailwind)</h1>
      <p>Double-click any card below to summon Byte, or tap him for tricks.</p>

      <Controls />

      <article
        data-byte-say="Built with Rust & WebAssembly!"
        data-byte-action="coding"
        style={{
          marginTop: 40,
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
          marginTop: 40,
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
        accentColor="#ec4899"
        scale={1.15}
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
