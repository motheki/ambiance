"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDraftSession } from "./use-draft-session";
import type { Board, DraftState } from "@/lib/board-types";
import { createDraftSecret, initial, validate } from "@/lib/draft";
import { BoardSkeleton } from "./board-primitives";
import {
  CAPABILITY_ARCHIVE_KEY,
  CAPABILITY_KEY,
  DraftErrorBoundary,
  downloadBackup,
  errorCode,
  failureMessage,
} from "./draft-recovery";
import { DraftRoom } from "./draft-room";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const MemoDraftRoom = memo(DraftRoom);

export function DraftBoard({ initialBoard }: { initialBoard: Board }) {
  return <PrivateDraft initialBoard={initialBoard} />;
}
function PrivateDraft({ initialBoard }: { initialBoard: Board }) {
  // A refreshed snapshot must never implicitly reset or rebind existing picks.
  const [board, setBoard] = useState(initialBoard);
  const latestBoard = useRef(initialBoard);
  const onBoard = useCallback((current: Board) => {
    latestBoard.current = current;
  }, []);
  const [secret, setSecret] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const lastLoaded = useRef<DraftState | null>(null);
  const onLoaded = useCallback((state: DraftState) => {
    lastLoaded.current = state;
  }, []);
  function connect() {
    try {
      let value = localStorage.getItem(CAPABILITY_KEY);
      if (!value) {
        value = createDraftSecret();
        localStorage.setItem(CAPABILITY_KEY, value);
      }
      if (!/^[a-f0-9]{64}$/.test(value)) throw new Error("Invalid capability");
      setSecret(value);
      setStorageError(null);
    } catch {
      setStorageError(
        "The private draft key could not be read or stored. Allow browser storage and retry, or explicitly start a new private draft. No draft data is stored in localStorage.",
      );
    }
  }
  useEffect(() => {
    // Browser-only capability creation must never happen in render or on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    connect();
  }, []);
  function startNew() {
    try {
      const previous = localStorage.getItem(CAPABILITY_KEY);
      if (previous && /^[a-f0-9]{64}$/.test(previous)) {
        const raw: unknown = JSON.parse(
          localStorage.getItem(CAPABILITY_ARCHIVE_KEY) ?? "[]",
        );
        if (
          !Array.isArray(raw) ||
          !raw.every((v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))
        )
          throw new Error("Invalid key archive");
        localStorage.setItem(
          CAPABILITY_ARCHIVE_KEY,
          JSON.stringify([...new Set([...raw, previous])]),
        );
      }
      const next = createDraftSecret();
      localStorage.setItem(CAPABILITY_KEY, next);
      lastLoaded.current = null;
      setBoard(latestBoard.current);
      setSecret(next);
      setAttempt((n) => n + 1);
      setStorageError(null);
      setNotice(
        "New private draft started. Previous saved drafts were not deleted.",
      );
    } catch {
      setStorageError(
        "A new private key could not be safely stored or archived. Nothing was reset. Check browser storage and retry.",
      );
    }
  }
  function backup() {
    if (lastLoaded.current) downloadBackup(lastLoaded.current);
    else
      setNotice(
        "No draft state has loaded in this session, so there is no backup to export. The existing database draft is still retained.",
      );
  }
  return (
    <>
      <p
        role="status"
        className={cn(notice ? "mb-4 text-sm text-primary" : "sr-only")}
      >
        {notice}
      </p>
      {storageError ? (
        <Alert variant="destructive">
          <AlertTitle>
            <h2>Private browser storage needs attention</h2>
          </AlertTitle>
          <AlertDescription className="mb-4">{storageError}</AlertDescription>
          <div className="flex flex-wrap gap-3">
            <Button onClick={connect}>Retry browser storage</Button>
            <Button
              variant="outline"
              onClick={() => {
                if (
                  window.confirm(
                    "Start a new private draft? Valid previous keys will be archived. Existing database drafts will not be deleted.",
                  )
                )
                  startNew();
              }}
            >
              Start new draft
            </Button>
          </div>
        </Alert>
      ) : secret ? (
        <DraftErrorBoundary
          key={`${secret}:${attempt}`}
          retry={() => setAttempt((n) => n + 1)}
          startNew={startNew}
          backup={backup}
        >
          <DraftSession
            board={board}
            secret={secret}
            onLoaded={onLoaded}
            onBoard={onBoard}
            startNew={startNew}
          />
        </DraftErrorBoundary>
      ) : (
        <BoardSkeleton />
      )}
    </>
  );
}
function DraftSession({
  board,
  secret,
  onLoaded,
  onBoard,
  startNew,
}: {
  board: Board;
  secret: string;
  onLoaded: (state: DraftState) => void;
  onBoard: (board: Board) => void;
  startNew: () => void;
}) {
  const {
    saved,
    pending,
    refreshing,
    verified,
    online,
    readError,
    fatal,
    failure,
    notice,
    persist,
    refresh,
  } = useDraftSession({ board, secret, onLoaded, onBoard });
  const state = useMemo(
    () => (saved ? validate(saved.state, board) : initial(board)),
    [saved, board],
  );
  const persistRoom = useCallback(
    (next: DraftState) => void persist(next),
    [persist],
  );
  if (fatal) throw fatal;
  const revision = saved?.revision ?? 0;
  const canRetry =
    failure &&
    failure.revision === revision &&
    ![
      "REVISION_CONFLICT",
      "BOARD_CHANGED",
      "INVALID_SECRET",
      "INVALID_STATE",
    ].includes(errorCode(failure.error) ?? "");
  const paused = pending || !verified || !online || !!readError || !!failure;
  return (
    <>
      <div
        aria-live="polite"
        className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
      >
        <span className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">
            {!online ? "Offline" : readError ? "Sync paused" : "Polling"}
          </Badge>
          <span>
            {pending
              ? "Saving… changes appear after confirmation"
              : saved === undefined
                ? "Loading private draft… editing paused"
                : `Private draft · revision ${revision} · ${!online ? "offline · editing paused" : readError ? "refresh failed · editing paused" : "checks every 4 seconds and on focus"}`}
          </span>
        </span>
        <span role="status">{notice}</span>
      </div>
      {!online || readError ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>
            {!online
              ? "Offline. Editing is paused until the saved draft can be checked."
              : "The latest board and draft could not be checked. Editing is paused; the last confirmed state is retained."}
          </AlertDescription>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={pending || refreshing || !online}
            onClick={() => void refresh()}
          >
            Retry refresh
          </Button>
        </Alert>
      ) : null}
      {failure ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{failureMessage(failure.error)}</AlertDescription>
          <div className="mt-3 flex flex-wrap gap-2">
            {canRetry ? (
              <Button
                variant="outline"
                size="sm"
                disabled={pending || refreshing || !verified || !online}
                onClick={() => void persist(failure.state, true)}
              >
                Retry failed save
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              disabled={pending || refreshing || !online}
              onClick={() => void refresh(true)}
            >
              Review saved draft
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadBackup(failure.state)}
            >
              Save attempted backup
            </Button>
          </div>
        </Alert>
      ) : null}
      {saved === undefined ? (
        <BoardSkeleton />
      ) : (
        <MemoDraftRoom
          board={board}
          state={state}
          busy={paused}
          persist={persistRoom}
          startNew={startNew}
        />
      )}
    </>
  );
}
