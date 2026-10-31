import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Render the same theme-matched vector composition used by the site mark. */
export default async function AppleIcon() {
  const mark = await readFile(
    join(process.cwd(), "public/brand/ambiance-apple-source.png"),
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><defs><filter id="tan" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="-0.917647 0 0 0 0.917647 0 -0.874510 0 0 0.874510 0 0 -0.811765 0 0.811765 0 0 0 1 0"/></filter></defs><image width="180" height="180" href="data:image/png;base64,${mark.toString("base64")}" filter="url(#tan)"/></svg>`;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#eadfcf",
      }}
    >
      {/* ImageResponse renders embedded SVG directly; this isn't a browser image. */}
      <img
        src={`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`}
        width={164}
        height={164}
        alt=""
      />
    </div>,
    size,
  );
}
