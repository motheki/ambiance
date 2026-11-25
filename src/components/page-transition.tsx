import { Suspense, ViewTransition, type ReactNode } from "react";

/**
 * The one route transition, mounted once around the page area by the root
 * layout. Every navigation updates this single boundary, so the outgoing and
 * incoming page (including loading states) are one snapshot pair: the old one
 * fades out completely before the new one fades in. Header and footer sit
 * outside it and never animate. Browser back/forward carries no type and
 * swaps instantly.
 */
export function RouteTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      default="none"
      update={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        "nav-lateral": "nav-lateral",
        default: "none",
      }}
    >
      {children}
    </ViewTransition>
  );
}

/**
 * Data arriving after navigation. Fallbacks hold no visible text, so the
 * skeleton fading out under the content never shows two text layers.
 */
export function DataReveal({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  return (
    <Suspense
      fallback={
        <ViewTransition default="none" exit="data-reveal">
          {fallback}
        </ViewTransition>
      }
    >
      <ViewTransition default="none" enter="data-reveal">
        {children}
      </ViewTransition>
    </Suspense>
  );
}
