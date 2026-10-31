import { Suspense, ViewTransition, type ReactNode } from "react";

/** Page-owned boundaries keep persistent navigation still during route changes. */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      default="none"
      enter={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        "nav-lateral": "page-fade",
        default: "none",
      }}
      exit={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        "nav-lateral": "page-fade",
        default: "none",
      }}
    >
      {children}
    </ViewTransition>
  );
}

/** Data reveals are separate transitions from the initial navigation. */
export function DataReveal({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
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
