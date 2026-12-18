"use client";
// A sortable column header — click to sort by the column, click again to
// reverse. ONE implementation for every table that sorts (Receivables' charge
// table, Check Requests); a page keeps its own key type and default direction.
import { ChevronDown, ChevronUp } from "lucide-react";
import { th, thL } from "./tableStyles";

export type Sort<K extends string> = { key: K; dir: 1 | -1 };

/** Same column: reverse it. A new column: `firstDir` (money columns start biggest first). */
export const nextSort = <K extends string>(s: Sort<K>, key: K, firstDir: 1 | -1 = 1): Sort<K> =>
  s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: firstDir };

export function SortTh<K extends string>({ k, sort, setSort, left, firstDir, children }: {
  k: K; sort: Sort<K>; setSort: (f: (s: Sort<K>) => Sort<K>) => void;
  left?: boolean; firstDir?: 1 | -1; children: React.ReactNode;
}) {
  const Icon = sort.dir === 1 ? ChevronUp : ChevronDown;
  return (
    <th style={{ ...(left ? thL : th), cursor: "pointer", whiteSpace: "nowrap", userSelect: "none" }}
      aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
      onClick={() => setSort((s) => nextSort(s, k, firstDir))}>
      {children}
      {sort.key === k && <Icon size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", marginLeft: 4 }} />}
    </th>
  );
}
