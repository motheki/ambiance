"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Board, DraftState, SavedDraft } from "@/lib/board-types";
import {
  BoardClientError,
  getBoard,
  getDraft,
  saveDraft,
} from "@/lib/board-client";
import { validate } from "@/lib/draft";

type FailedSave = { error: unknown; state: DraftState; revision: number };
type Session = {
  saved: SavedDraft | null | undefined;
  pending: boolean;
  refreshing: boolean;
  verified: boolean;
  online: boolean;
  readError: unknown;
  fatal: unknown;
  failure: FailedSave | null;
  notice: string;
};

export function useDraftSession({
  board,
  secret,
  onLoaded,
  onBoard,
}: {
  board: Board;
  secret: string;
  onLoaded: (state: DraftState) => void;
  onBoard: (board: Board) => void;
}) {
  const [session, setSession] = useState<Session>({
    saved: undefined,
    pending: false,
    refreshing: true,
    verified: false,
    online: false,
    readError: null,
    fatal: null,
    failure: null,
    notice: "",
  });
  const actions = useRef<{
    persist: (
      next: DraftState,
      retry: boolean,
      revision: number,
    ) => Promise<void>;
    refresh: (review?: boolean) => Promise<void>;
  } | null>(null);

  useEffect(() => {
    // Each effect owns its requests, including Strict Mode's setup/cleanup cycle.
    let active = true;
    let epoch = 0;
    let saved: SavedDraft | null | undefined;
    let failure: FailedSave | null = null;
    let pending = false;
    let healthy = false;
    let read: AbortController | null = null;
    let write: AbortController | null = null;
    const update = (patch: Partial<Session>) => {
      if (active) setSession((current) => ({ ...current, ...patch }));
    };
    const cancelRead = () => {
      ++epoch;
      read?.abort();
      read = null;
    };
    async function refresh(review = false) {
      if (!active || pending || !navigator.onLine || (read && !review)) return;
      cancelRead();
      const ticket = epoch;
      const controller = new AbortController();
      read = controller;
      update({ refreshing: true, online: true });
      try {
        const [boardResult, draftResult] = await Promise.allSettled([
          getBoard(controller.signal),
          getDraft(secret, controller.signal),
        ]);
        if (!active || ticket !== epoch) return;
        // The draft endpoint may reject an old snapshot. Still retain the new board
        // for an explicitly confirmed new draft, and retain any recoverable picks.
        if (boardResult.status === "fulfilled" && boardResult.value)
          onBoard(boardResult.value);
        if (
          draftResult.status === "fulfilled" &&
          draftResult.value &&
          draftResult.value.revision >= (saved?.revision ?? 0)
        )
          onLoaded(draftResult.value.state);
        if (boardResult.status === "rejected") throw boardResult.reason;
        const currentBoard = boardResult.value;
        if (!currentBoard)
          throw new BoardClientError(
            "BOARD_UNAVAILABLE",
            "The published board is unavailable.",
          );
        if (currentBoard.snapshotId !== board.snapshotId)
          throw new BoardClientError(
            "BOARD_CHANGED",
            "The board snapshot changed.",
          );
        if (draftResult.status === "rejected") throw draftResult.reason;
        const currentDraft = draftResult.value;
        // Never roll back a confirmed save, even if an intermediary serves stale data.
        if ((currentDraft?.revision ?? 0) < (saved?.revision ?? 0))
          throw new BoardClientError(
            "STALE_RESPONSE",
            "The API returned an older revision.",
          );
        if (currentDraft) validate(currentDraft.state, board);
        // Revisions are immutable: keep Room's state identity on unchanged polls.
        if (saved === undefined || saved?.revision !== currentDraft?.revision)
          saved = currentDraft;
        healthy = true;
        if (review) failure = null;
        update({
          saved,
          verified: true,
          readError: null,
          failure,
          ...(review
            ? {
                notice:
                  "Reviewing the latest server revision. The failed action was not reapplied.",
              }
            : {}),
        });
      } catch (error) {
        if (!active || ticket !== epoch) return;
        healthy = false;
        const code =
          error instanceof Error && "code" in error ? error.code : undefined;
        update({
          verified: false,
          readError: error,
          ...([
            "BOARD_CHANGED",
            "INVALID_SECRET",
            "INVALID_STATE",
            "INVALID_RESPONSE",
          ].includes(String(code))
            ? { fatal: error }
            : {}),
        });
      } finally {
        controller.abort();
        if (active && ticket === epoch) {
          read = null;
          update({ refreshing: false });
        }
      }
    }
    async function persist(
      next: DraftState,
      retry: boolean,
      renderedRevision: number,
    ) {
      // Only this effect's verified state permits a save during a background read.
      if (
        !active ||
        pending ||
        !navigator.onLine ||
        !healthy ||
        saved === undefined
      )
        return;
      if (retry) {
        if (
          !failure ||
          failure.revision !== (saved?.revision ?? 0) ||
          (failure.error instanceof BoardClientError &&
            failure.error.code === "REVISION_CONFLICT")
        )
          return;
      } else if (failure || renderedRevision !== (saved?.revision ?? 0)) return;
      // Invalidate every read started before this mutation, even if abort is ignored.
      cancelRead();
      const ticket = epoch;
      const expectedRevision =
        retry && failure ? failure.revision : (saved?.revision ?? 0);
      const state = retry && failure ? failure.state : next;
      pending = true;
      const controller = new AbortController();
      write = controller;
      update({ pending: true, refreshing: false, notice: "" });
      try {
        const confirmed = await saveDraft(
          secret,
          state,
          expectedRevision,
          board,
          controller.signal,
        );
        if (!active || ticket !== epoch) return;
        saved = confirmed;
        failure = null;
        healthy = navigator.onLine;
        onLoaded(confirmed.state);
        update({
          saved,
          verified: healthy,
          failure: null,
          readError: null,
          notice: "Draft saved securely.",
        });
      } catch (error) {
        if (!active || ticket !== epoch) return;
        failure = { error, state, revision: expectedRevision };
        update({ failure });
      } finally {
        if (active && ticket === epoch) {
          pending = false;
          write = null;
          update({ pending: false });
          // No automatic replays. Reconcile conflicts/uncertain commits by reading only.
          if (failure) void refresh();
        }
      }
    }
    const focus = () => {
      void refresh();
    };
    const connectivity = () => {
      healthy = false;
      update({ online: navigator.onLine, verified: false });
      if (navigator.onLine) void refresh();
      else {
        if (!pending) cancelRead();
        update({ refreshing: false });
      }
    };
    actions.current = { persist, refresh };
    // Activity preserves React state but restarts effects after navigation.
    // A cancelled write's old finally cannot run here; reconcile by reading,
    // never by replaying the write or retaining its stale pending flag.
    update({
      pending: false,
      refreshing: true,
      verified: false,
      online: navigator.onLine,
    });
    void refresh();
    const interval = window.setInterval(focus, 4000);
    window.addEventListener("focus", focus);
    window.addEventListener("online", connectivity);
    window.addEventListener("offline", connectivity);
    return () => {
      active = false;
      ++epoch;
      actions.current = null;
      window.clearInterval(interval);
      window.removeEventListener("focus", focus);
      window.removeEventListener("online", connectivity);
      window.removeEventListener("offline", connectivity);
      read?.abort();
      write?.abort();
    };
  }, [board, secret, onLoaded, onBoard]);

  const renderedRevision = session.saved?.revision;
  // Keep the rendered revision in the closure, never substitute the latest ref.
  const persist = useCallback(
    (state: DraftState, retry = false) =>
      actions.current?.persist(state, retry, renderedRevision ?? 0),
    [renderedRevision],
  );
  return {
    ...session,
    persist,
    refresh: (review = false) => actions.current?.refresh(review),
  };
}
