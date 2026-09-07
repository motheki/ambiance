"use client";
import { useRef } from "react";
import type { Dialog } from "@base-ui/react/dialog";

/** Controlled dialogs can be opened from multiple buttons without one trigger. */
export function useDialogFocus(): Pick<
  Dialog.Popup.Props,
  "initialFocus" | "finalFocus"
> {
  const opener = useRef<HTMLElement | null>(null);
  return {
    initialFocus: () => {
      opener.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      return true;
    },
    finalFocus: () => (opener.current?.isConnected ? opener.current : true),
  };
}
