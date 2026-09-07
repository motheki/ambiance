"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { Board } from "@/lib/board-types";

export function Freshness({ board }: { board: Board }) {
  const [stale, setStale] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () =>
      setStale(
        !Number.isFinite(Date.parse(board.ranking_date)) ||
          Date.now() - Date.parse(board.ranking_date) > 2 * 86400000,
      );
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [board.ranking_date]);
  return (
    <Alert>
      <Info aria-hidden="true" />
      <AlertTitle>
        {stale ? "Stale rankings" : "Source snapshot"}
        {board.offline ? " · Offline rebuild" : ""}
      </AlertTitle>
      <AlertDescription>
        <p>
          Rankings {board.ranking_date} · Projections {board.projection_date} ·
          Reviewed {board.editorial_date ?? "not supplied"}. Draft changes refresh
          periodically; external feeds do not. Verify news before picking.{" "}
          <Link
            className="whitespace-nowrap text-primary underline underline-offset-4"
            href="/sources"
          >
            View source audit ↗
          </Link>
        </p>
      </AlertDescription>
    </Alert>
  );
}
