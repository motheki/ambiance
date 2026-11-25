"use client";

import { getImageProps } from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { imageKind, safeImageUrl, type EntityImageKind } from "@/components/data/image-url";

/** One size scale for every avatar and logo on the site. */
export const ENTITY_IMAGE_SIZES = { xs: 20, sm: 28, md: 40, lg: 64, xl: 96 } as const;
export type EntityImageSize = keyof typeof ENTITY_IMAGE_SIZES;
export type { EntityImageKind } from "@/components/data/image-url";

/**
 * A fixed box with a neutral placeholder; the image fades in over it once it
 * loads. Logos are contained in a rounded square so marks are never cropped;
 * headshots cover a circle. No initials, so nothing swaps when the image paints.
 */
export function EntityImage({
  src,
  name,
  size = "md",
  kind,
  decorative = false,
  priority = false,
  className,
}: {
  src?: string | null;
  name: string;
  size?: EntityImageSize;
  kind?: EntityImageKind;
  decorative?: boolean;
  priority?: boolean;
  className?: string;
}) {
  const url = safeImageUrl(src);
  const resolved = kind ?? imageKind(url);
  const px = ENTITY_IMAGE_SIZES[size];
  // Keyed by URL: a mounted image that failed must still load a new source.
  const [status, setStatus] = useState<{ url?: string; value: "idle" | "loading" | "error" }>({
    url,
    value: "idle",
  });
  const state = status.url === url ? status.value : "idle";
  const setState = (value: "idle" | "loading" | "error") => setStatus({ url, value });
  // Server-rendered images that already painted stay visible; only images
  // still loading after hydration fade in.
  const image = (element: HTMLImageElement | null) => {
    if (!element || state !== "idle") return;
    if (!element.complete) setState("loading");
    else if (element.naturalWidth === 0) setState("error");
  };
  const props = url
    ? getImageProps({
        src: url,
        alt: "",
        width: px,
        height: px,
        sizes: `${px}px`,
        quality: 75,
        loading: priority ? "eager" : "lazy",
      }).props
    : undefined;
  return (
    <span
      data-slot="entity-image"
      data-kind={resolved}
      data-size={size}
      data-state={props ? state : "empty"}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
      style={{ width: px, height: px }}
      className={cn("entity-image", className)}
    >
      {props && state !== "error" && (
        // getImageProps supplies the optimized srcSet; next/image cannot take a ref-driven fade.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          {...props}
          ref={image}
          alt=""
          onLoad={() => setState("idle")}
          onError={() => setState("error")}
        />
      )}
    </span>
  );
}
