import { ArrowUpRight } from "lucide-react";
import type { NflSource } from "@/lib/nfl-types";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { imageUrl } from "@/components/nfl-ui";

export function SourceNotes({ sources }: { sources: NflSource[] }) {
  if (!sources.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Imported dataset inventory</h2>
        </CardTitle>
        <CardDescription>
          Latest successful retrieval by source family. Some archived datasets
          are not displayed in the app.
        </CardDescription>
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
                    className="inline-flex min-h-11 w-fit items-center gap-2 font-medium underline underline-offset-4"
                  >
                    {source.name}{" "}
                    <ArrowUpRight aria-hidden="true" className="size-4" />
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
    </Card>
  );
}
