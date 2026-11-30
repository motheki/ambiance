import type { CSSProperties, ReactNode } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatAverage, formatStat } from "@/lib/format";
import {
  type Lookup,
  type StatCategory,
  type StatColumn,
  type StatRef,
} from "@/components/nfl/stat-columns";
import { cn } from "@/lib/utils";

export function StatAbbr({ column }: { column: Pick<StatColumn, "abbr" | "label"> }) {
  return (
    <abbr title={column.label} className="cursor-help no-underline">
      {column.abbr}
    </abbr>
  );
}

/** Totals become per-game averages; rates and ratings are already per play. */
export function statCell(column: StatColumn, get: Lookup, games?: number | null): string {
  const value = column.value(get);
  if (games === undefined || column.kind !== "count") return formatStat(value, column.kind);
  return value === null || !games ? formatStat(null) : formatAverage(value / games);
}

export type StatLine = {
  key: string;
  /** Row header, e.g. "2026" or "Career". */
  label: ReactNode;
  get: Lookup;
  /** When set, counts are shown per game. */
  games?: number | null;
};

/**
 * One table per category (Passing, Rushing…): the category names the first
 * column, the statistics are the columns and each line is a row. Compact on
 * small screens; from lg the tables fill their panel, and shorter categories
 * are padded with empty columns so every table shares one column grid.
 */
export function StatLineTables({
  categories,
  lines,
  label,
}: {
  categories: StatCategory[];
  lines: StatLine[];
  /** Accessible table name prefix, e.g. "2026 regular season". */
  label: string;
}) {
  const width = Math.max(0, ...categories.map((category) => category.columns.length));
  const spacers = (category: StatCategory) =>
    Array.from({ length: width - category.columns.length }, (_, index) => (
      <td key={`spacer-${index}`} aria-hidden="true" className="hidden p-0 lg:table-cell" />
    ));
  return (
    <div className="flex flex-col gap-1">
      {categories.map((category) => (
        <Table
          key={category.id}
          aria-label={`${category.label}, ${label}`}
          className="w-auto min-w-full sm:min-w-0 lg:w-full lg:min-w-(--stat-table-min) lg:table-fixed"
          style={{ "--stat-table-min": `${7 + width * 4}rem` } as CSSProperties}
        >
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className="w-28 min-w-28 text-foreground">
                {category.label}
              </TableHead>
              {category.columns.map((column) => (
                <TableHead
                  key={column.id}
                  scope="col"
                  numeric
                  className="w-16 min-w-14 lg:w-auto lg:min-w-0"
                >
                  <StatAbbr column={column} />
                </TableHead>
              ))}
              {spacers(category)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.key}>
                <TableHead scope="row" className="h-10 text-sm font-medium text-muted-foreground">
                  {line.label}
                </TableHead>
                {category.columns.map((column) => (
                  <TableCell key={column.id} numeric className="h-10">
                    {statCell(column, line.get, line.games)}
                  </TableCell>
                ))}
                {spacers(category)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ))}
    </div>
  );
}

export type LeadColumn<Row> = {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  numeric?: boolean;
  className?: string;
};

/**
 * A row-per-period table (game log, career, roster): identifying columns,
 * then statistics grouped under their category so "YDS" is never ambiguous.
 */
export function GroupedStatTable<Row extends { key: string; get: Lookup }>({
  label,
  lead,
  stats,
  rows,
  footer,
  rowClassName,
  className,
  containerClassName,
  groupHeader = true,
}: {
  className?: string;
  /** Classes for the scrolling wrapper, e.g. to keep the table whole in a column flow. */
  containerClassName?: string;
  /** Off when the table holds one category that its first header already names. */
  groupHeader?: boolean;
  label: string;
  lead: LeadColumn<Row>[];
  stats: StatRef[];
  rows: Row[];
  footer?: Row[];
  rowClassName?: (row: Row) => string | undefined;
}) {
  const groups: { category: StatCategory; span: number }[] = [];
  for (const { category } of stats) {
    const last = groups.at(-1);
    if (last?.category.id === category.id) last.span++;
    else groups.push({ category, span: 1 });
  }
  const grouped = groupHeader && stats.length > 0;
  const statCells = (row: Row) =>
    stats.map(({ category, column }, index) => (
      <TableCell
        key={`${category.id}-${column.id}`}
        numeric
        className={cn(index > 0 && stats[index - 1].category.id !== category.id && "pl-5")}
      >
        {statCell(column, row.get)}
      </TableCell>
    ));
  const leadCells = (row: Row, header: boolean) =>
    lead.map((column, index) =>
      index === 0 && header ? (
        <TableHead
          key={column.key}
          scope="row"
          className={cn("text-sm font-normal text-foreground", column.className)}
        >
          {column.cell(row)}
        </TableHead>
      ) : (
        <TableCell key={column.key} numeric={column.numeric} className={column.className}>
          {column.cell(row)}
        </TableCell>
      ),
    );
  return (
    <Table aria-label={label} className={className} containerClassName={containerClassName}>
      <TableHeader>
        {grouped && (
          <TableRow className="border-0 hover:bg-transparent">
            <TableHead colSpan={lead.length} className="h-6" />
            {groups.map(({ category, span }, index) => (
              <TableHead
                key={`${category.id}-${index}`}
                colSpan={span}
                scope="colgroup"
                className={cn(
                  "h-6 text-left text-[0.6875rem] font-semibold tracking-wide text-foreground",
                  index > 0 && "pl-5",
                )}
              >
                {category.label}
              </TableHead>
            ))}
          </TableRow>
        )}
        <TableRow className="hover:bg-transparent">
          {lead.map((column) => (
            <TableHead
              key={column.key}
              scope="col"
              numeric={column.numeric}
              className={column.className}
            >
              {column.header}
            </TableHead>
          ))}
          {stats.map(({ category, column }, index) => (
            <TableHead
              key={`${category.id}-${column.id}`}
              scope="col"
              numeric
              className={cn(
                "min-w-11",
                index > 0 && stats[index - 1].category.id !== category.id && "pl-5",
              )}
            >
              <StatAbbr column={{ abbr: column.abbr, label: column.label }} />
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.key} className={rowClassName?.(row)}>
            {leadCells(row, true)}
            {statCells(row)}
          </TableRow>
        ))}
      </TableBody>
      {footer && footer.length > 0 && (
        <TableFooter className="bg-transparent">
          {footer.map((row) => (
            <TableRow key={row.key} className="font-semibold hover:bg-transparent">
              {leadCells(row, true)}
              {statCells(row)}
            </TableRow>
          ))}
        </TableFooter>
      )}
    </Table>
  );
}
