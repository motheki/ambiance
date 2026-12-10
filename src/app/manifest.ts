import type { MetadataRoute } from "next";

/** The name and icon a browser uses when the site is saved to a home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Counter Culture",
    short_name: "Counter Culture",
    description: "NFL and college football statistics from published public records.",
    start_url: "/",
    // A saved link, not an app: it opens in the browser like any other page.
    display: "browser",
    background_color: "#eadfcf",
    theme_color: "#eadfcf",
    icons: [
      { src: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      { src: "/apple-icon.png", type: "image/png", sizes: "180x180" },
    ],
  };
}
