"use client";

import { Component, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DraftState } from "@/lib/board-types";
import { exportBackup } from "@/lib/draft";
import { useDialogFocus } from "./use-dialog-focus";

export const CAPABILITY_KEY = "ambiance:draft-capability:v1";
export const CAPABILITY_ARCHIVE_KEY = "ambiance:draft-capability-backups:v1";
export function downloadBackup(state: DraftState) {
  const url = URL.createObjectURL(
    new Blob([exportBackup(state)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `ambiance-draft-${state.season}-backup.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function errorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  )
    return error.code;
  return undefined;
}
export function failureMessage(error: unknown): string {
  switch (errorCode(error)) {
    case "BOARD_CHANGED":
      return "A new board has been published. This draft belongs to the previous snapshot and has not been overwritten. Start a new draft to continue.";
    case "REVISION_CONFLICT":
      return "The revision changed before this save could be confirmed. Another tab or an earlier retry may have saved. Review the latest saved draft before making another selection.";
    case "INVALID_STATE":
      return "The draft did not pass validation. Your previous saved state is unchanged. Check the backup or selection.";
    case "INVALID_SECRET":
      return "The browser’s private draft key is invalid. Start a new private draft; existing drafts will not be overwritten.";
    case "BOARD_UNAVAILABLE":
      return "The published board is unavailable. Your draft is unchanged. Retry after the board is restored.";
    default:
      return "The request could not be confirmed. A save may already have committed. Review the saved draft, or retry the same action with its original revision; a retry cannot overwrite a newer revision.";
  }
}
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const focus = useDialogFocus();
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent {...focus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="leading-6">
            {description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
function RecoveryPanel({
  error,
  retry,
  startNew,
  backup,
}: {
  error: Error;
  retry: () => void;
  startNew: () => void;
  backup: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <section
      className="rounded-xl border border-amber-300/25 bg-card p-7"
      role="alert"
    >
      <p className="text-xs uppercase tracking-widest text-amber-200">
        Draft needs attention
      </p>
      <h2 className="my-3 text-xl font-semibold">
        Your previous draft is protected.
      </h2>
      <p className="mb-5 max-w-2xl text-sm leading-6 text-muted-foreground">
        {failureMessage(error)}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={retry}>
          Retry saved draft
        </Button>
        <Button variant="outline" onClick={backup}>
          Save last loaded backup
        </Button>
        <Button onClick={() => setConfirm(true)}>Start new draft</Button>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        A new draft gets a new private key. The old key is archived in this
        browser; the old database record is retained.
      </p>
      <ConfirmDialog
        open={confirm}
        title="Start a new private draft?"
        description="This switches to an empty draft on the current board. The previous draft is not deleted. Save a backup first if it is available."
        confirmLabel="Start new draft"
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          startNew();
        }}
      />
    </section>
  );
}
export class DraftErrorBoundary extends Component<
  {
    children: ReactNode;
    retry: () => void;
    startNew: () => void;
    backup: () => void;
  },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? (
      <RecoveryPanel
        error={this.state.error}
        retry={this.props.retry}
        startNew={this.props.startNew}
        backup={this.props.backup}
      />
    ) : (
      this.props.children
    );
  }
}
