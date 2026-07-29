'use client';

import { useId, useState, type ReactNode } from 'react';
import { DataTable, type DataTableColumn } from '../ui/DataTable';

/**
 * WCAG: charts must not be the only channel for the data. Every chart accepts a
 * `dataTableToggle` that reveals the same numbers as a keyboard-reachable table.
 */
export interface DataTableToggle<T = Record<string, unknown>> {
  columns: DataTableColumn<T>[];
  rows: T[];
  label?: string;
}

export interface ChartFrameProps {
  children: ReactNode;
  /** Renders `.chartbox sm` (210px) instead of `.chartbox` (250px). */
  small?: boolean;
  /** Accessible description of what the chart shows. */
  ariaLabel?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generic table payload is erased at this boundary
  dataTableToggle?: DataTableToggle<any>;
}

export function ChartFrame({
  children,
  small,
  ariaLabel,
  dataTableToggle,
}: ChartFrameProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <>
      <figure
        className={small ? 'chartbox sm' : 'chartbox'}
        style={{ margin: 0 }}
        role="img"
        aria-label={ariaLabel}
      >
        {children}
      </figure>
      {dataTableToggle ? (
        <>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={panelId}
            style={{
              marginTop: 6,
              fontSize: 11.5,
              fontFamily: 'inherit',
              border: '1px solid #e6e9f0',
              borderRadius: 8,
              background: '#fbfcfe',
              color: '#616a79',
              padding: '3px 10px',
              cursor: 'pointer',
            }}
          >
            {open ? '收起数据表' : dataTableToggle.label ?? '查看数据表'}
          </button>
          {open ? (
            <div id={panelId}>
              <DataTable
                columns={dataTableToggle.columns}
                rows={dataTableToggle.rows}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}

export default ChartFrame;
