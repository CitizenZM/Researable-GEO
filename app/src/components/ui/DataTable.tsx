'use client';

import { useMemo, useState, type ReactNode } from 'react';

export type CellAlign = 'left' | 'right' | 'center';

export interface DataTableColumn<T> {
  /** Property key on the row, also the column identity. */
  key: keyof T & string;
  label: ReactNode;
  align?: CellAlign;
  /** Custom cell renderer. Sorting still uses the raw `row[key]` value. */
  render?: (row: T, index: number) => ReactNode;
  /** Defaults to true. */
  sortable?: boolean;
  width?: string;
}

export interface DataTableSort<T> {
  key: keyof T & string;
  dir: 'asc' | 'desc';
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  defaultSort?: DataTableSort<T>;
  /** Fired on cell click — used for drill-down into evidence / source refs. */
  onCellDrill?: (row: T, column: DataTableColumn<T>, rowIndex: number) => void;
  caption?: ReactNode;
  /** Stable row identity; falls back to index. */
  rowKey?: (row: T, index: number) => string;
  className?: string;
}

type SortableValue = string | number | boolean | null | undefined;

function compare(a: unknown, b: unknown): number {
  const av = a as SortableValue;
  const bv = b as SortableValue;
  // Missing values always sink, regardless of direction inversion below.
  if (av === null || av === undefined) return bv === null || bv === undefined ? 0 : 1;
  if (bv === null || bv === undefined) return -1;
  if (typeof av === 'number' && typeof bv === 'number') return av - bv;
  if (typeof av === 'boolean' && typeof bv === 'boolean') {
    return Number(av) - Number(bv);
  }
  return String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric: true });
}

export function DataTable<T>({
  columns,
  rows,
  defaultSort,
  onCellDrill,
  caption,
  rowKey,
  className,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<DataTableSort<T> | undefined>(defaultSort);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort(
      (a, b) => compare(a[sort.key], b[sort.key]) * dir,
    );
  }, [rows, sort]);

  const toggle = (col: DataTableColumn<T>) => {
    if (col.sortable === false) return;
    setSort((prev) =>
      prev && prev.key === col.key
        ? { key: col.key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key: col.key, dir: 'asc' },
    );
  };

  return (
    <table className={className ? `presc ${className}` : 'presc'}>
      {caption ? <caption>{caption}</caption> : null}
      <thead>
        <tr>
          {columns.map((col) => {
            const sortable = col.sortable !== false;
            const active = sort?.key === col.key;
            return (
              <th
                key={col.key}
                scope="col"
                style={{
                  textAlign: col.align ?? 'left',
                  width: col.width,
                  cursor: sortable ? 'pointer' : 'default',
                }}
                role={sortable ? 'button' : undefined}
                tabIndex={sortable ? 0 : undefined}
                aria-sort={
                  active
                    ? sort.dir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : sortable
                      ? 'none'
                      : undefined
                }
                onClick={sortable ? () => toggle(col) : undefined}
                onKeyDown={
                  sortable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggle(col);
                        }
                      }
                    : undefined
                }
              >
                {col.label}
                {active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : null}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted.map((row, i) => (
          <tr key={rowKey ? rowKey(row, i) : i}>
            {columns.map((col) => (
              <td
                key={col.key}
                style={{
                  textAlign: col.align ?? 'left',
                  cursor: onCellDrill ? 'pointer' : undefined,
                }}
                onClick={
                  onCellDrill ? () => onCellDrill(row, col, i) : undefined
                }
              >
                {col.render ? col.render(row, i) : (row[col.key] as ReactNode)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default DataTable;
