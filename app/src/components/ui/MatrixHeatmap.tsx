'use client';

import type { MatrixState } from '@/lib/tokens';

/** `undefined` means the cell was never collected — it is NOT a zero. */
export type MatrixCell = MatrixState | undefined;

const CELL_CLASS: Record<MatrixState, string> = {
  full: 'c-full',
  part: 'c-part',
  none: 'c-none',
};

const CELL_LABEL: Record<MatrixState, string> = {
  full: '#1',
  part: '#2',
  none: '—',
};

const CELL_TITLE: Record<MatrixState, string> = {
  full: '全中（已拿下）',
  part: '部分命中（一步能抢）',
  none: '全军覆没（必补）',
};

export interface MatrixHeatmapProps {
  rowLabels: string[];
  colLabels: string[];
  /** `cells[rowIndex][colIndex]`. */
  cells: MatrixCell[][];
  /** Header for the top-left corner cell. */
  cornerLabel?: string;
  onCellClick?: (rowIndex: number, colIndex: number, cell: MatrixCell) => void;
}

export function MatrixHeatmap({
  rowLabels,
  colLabels,
  cells,
  cornerLabel = '问题 \\ 引擎',
  onCellClick,
}: MatrixHeatmapProps) {
  return (
    <div
      className="matrix"
      role="table"
      style={{
        gridTemplateColumns: `minmax(180px,1.6fr) repeat(${colLabels.length},1fr)`,
      }}
    >
      <div className="h" role="columnheader">
        {cornerLabel}
      </div>
      {colLabels.map((c) => (
        <div
          key={c}
          className="h"
          role="columnheader"
          style={{ textAlign: 'center' }}
        >
          {c}
        </div>
      ))}

      {rowLabels.map((rowLabel, r) => (
        <MatrixRow
          key={rowLabel}
          rowLabel={rowLabel}
          rowIndex={r}
          cells={cells[r] ?? []}
          colCount={colLabels.length}
          colLabels={colLabels}
          onCellClick={onCellClick}
        />
      ))}
    </div>
  );
}

interface MatrixRowProps {
  rowLabel: string;
  rowIndex: number;
  cells: MatrixCell[];
  colCount: number;
  colLabels: string[];
  onCellClick?: (rowIndex: number, colIndex: number, cell: MatrixCell) => void;
}

/** Fragment-only helper so the CSS grid stays a single flat grid container. */
function MatrixRow({
  rowLabel,
  rowIndex,
  cells,
  colCount,
  colLabels,
  onCellClick,
}: MatrixRowProps) {
  return (
    <>
      <div className="q" role="rowheader">
        {rowLabel}
      </div>
      {Array.from({ length: colCount }, (_, c) => {
        const cell = cells[c];
        const clickable = Boolean(onCellClick);
        const title = cell
          ? `${rowLabel} × ${colLabels[c]}：${CELL_TITLE[cell]}`
          : '未采集';
        return (
          <div
            key={c}
            role="cell"
            className={cell ? `cell ${CELL_CLASS[cell]}` : 'cell'}
            title={title}
            aria-label={title}
            tabIndex={clickable ? 0 : undefined}
            style={
              cell
                ? clickable
                  ? { cursor: 'pointer' }
                  : undefined
                : {
                    background: '#fafbfd',
                    color: '#9aa3b2',
                    border: '1px dashed #e6e9f0',
                    cursor: clickable ? 'pointer' : undefined,
                  }
            }
            onClick={
              clickable ? () => onCellClick?.(rowIndex, c, cell) : undefined
            }
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onCellClick?.(rowIndex, c, cell);
                    }
                  }
                : undefined
            }
          >
            {cell ? CELL_LABEL[cell] : '·'}
          </div>
        );
      })}
    </>
  );
}

export default MatrixHeatmap;
