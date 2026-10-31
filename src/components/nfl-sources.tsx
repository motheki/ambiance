import Link from "next/link";
import type { NflSource } from "@/lib/nfl-types";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { imageUrl } from "@/components/nfl-ui";

export function SourceNotes({ sources }: { sources: NflSource[] }) {
  if (!sources.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Sources &amp; freshness</h2>
        </CardTitle>
        <CardDescription>Published records behind this view.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-4">
          {sources.map((source, index) => {
            const url = imageUrl(source.url);
            const stamp = new Date(source.retrievedAt);
            return (
              <li
                key={`${source.url}-${index}`}
                className="flex flex-col gap-1 text-sm"
              >
                {url ? (
                  <a
                    href={url}
                    className="w-fit font-medium underline underline-offset-4"
                  >
                    {source.name} ↗
                  </a>
                ) : (
                  <span className="font-medium">{source.name}</span>
                )}
                <p className="text-xs text-muted-foreground">
                  {Number.isNaN(stamp.getTime()) ? (
                    "Import date unavailable"
                  ) : (
                    <>
                      Imported{" "}
                      <time dateTime={stamp.toISOString()}>
                        {stamp.toLocaleString("en-US", {
                          timeZone: "UTC",
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}{" "}
                        UTC
                      </time>
                    </>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {source.license}
                </p>
              </li>
            );
          })}
        </ul>
      </CardContent>
      <CardFooter>
        <Link href="/sources" className="text-xs underline underline-offset-4">
          Data attribution and coverage
        </Link>
      </CardFooter>
    </Card>
  );
}
