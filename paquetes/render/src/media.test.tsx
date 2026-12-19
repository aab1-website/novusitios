import { fakeMediaRef } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MEDIA_ASPECT_CLASSES, MediaImage, nullMediaResolver, type MediaResolver } from "./media.tsx";

const fakeImage = (n: number, alt?: string) => (alt === undefined ? { media: fakeMediaRef(n) } : { media: fakeMediaRef(n), alt });

const fakeResolver: MediaResolver = { resolve: () => ({ src: "/archivo-falso.jpg", width: 800, height: 600, alt: "Alt del registro" }) };

describe("MediaImage sin archivo", () => {
  it("con texto alternativo dibuja un marcador anunciado como imagen", () => {
    const html = renderToStaticMarkup(<MediaImage image={fakeImage(1, "Un chal")} aspect="4:3" sizes="100vw" ctx={{ media: nullMediaResolver }} />);
    expect(html).toContain("data-media-placeholder");
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Un chal"');
    expect(html).toContain("bg-surface");
    expect(html).toContain("aspect-[4/3]");
    expect(html).not.toContain("<img");
  });

  it("con texto vacío o ausente es decorativo", () => {
    for (const image of [fakeImage(1, ""), fakeImage(1)]) {
      const html = renderToStaticMarkup(<MediaImage image={image} aspect="1:1" sizes="100vw" ctx={{ media: nullMediaResolver }} />);
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toContain("role=");
      expect(html).not.toContain("aria-label");
    }
  });

  it("cada proporción del esquema tiene su clase", () => {
    expect(Object.keys(MEDIA_ASPECT_CLASSES).sort()).toEqual(["16:9", "1:1", "21:10", "3:2", "4:3"]);
    expect(Object.isFrozen(MEDIA_ASPECT_CLASSES)).toBe(true);
    expect(Object.isFrozen(nullMediaResolver)).toBe(true);
  });
});

describe("MediaImage con archivo (resolutor falso)", () => {
  it("dibuja la imagen sin optimizar y usa el texto alternativo del uso, o el del registro", () => {
    const own = renderToStaticMarkup(<MediaImage image={fakeImage(1, "Mi texto")} aspect="16:9" sizes="50vw" ctx={{ media: fakeResolver }} />);
    expect(own).toContain('src="/archivo-falso.jpg"');
    expect(own).toContain('alt="Mi texto"');
    expect(own).not.toContain("/_next/image");
    expect(own).not.toContain("data-media-placeholder");
    const registry = renderToStaticMarkup(<MediaImage image={fakeImage(1)} aspect="16:9" sizes="50vw" ctx={{ media: fakeResolver }} />);
    expect(registry).toContain('alt="Alt del registro"');
  });
});
