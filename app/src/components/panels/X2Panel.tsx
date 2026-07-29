'use client';

import { useCallback, useMemo, useState } from 'react';
import { EmptyState, Note, PanelSection, Pill } from '@/components/ui';
import { COLORS, type ConfidenceLevel } from '@/lib/tokens';
import {
  prescriptionsToCsv,
  type Prescription,
  type PrescriptionStatus,
} from '@/lib/modules/x2-prescriptions';

const STATUS_LABEL: Record<PrescriptionStatus, string> = {
  todo: '待办',
  in_progress: '进行中',
  done: '已完成',
  dropped: '已放弃',
};

const STATUS_ORDER: PrescriptionStatus[] = ['todo', 'in_progress', 'done', 'dropped'];

type SortKey = 'action' | 'targetSurface' | 'sourceModules' | 'priority' | 'dualEngine' | 'status';

interface SortState {
  key: SortKey;
  dir: 'asc' | 'desc';
}

type DualFilter = 'all' | 'yes' | 'no';
type StatusFilter = 'all' | PrescriptionStatus;

function sortValue(p: Prescription, key: SortKey): string | number {
  switch (key) {
    case 'priority':
      return p.priority;
    case 'dualEngine':
      return p.dualEngine ? 1 : 0;
    case 'targetSurface':
      return p.targetSurface ?? '';
    case 'sourceModules':
      return p.sourceModules.join('+');
    case 'status':
      return STATUS_ORDER.indexOf(p.status);
    default:
      return p.action;
  }
}

const selectStyle: React.CSSProperties = {
  fontFamily: 'inherit',
  fontSize: 11.5,
  color: COLORS.ink,
  background: '#fff',
  border: `1px solid ${COLORS.line}`,
  borderRadius: 8,
  padding: '3px 6px',
};

export interface X2PanelProps {
  prescriptions: Prescription[];
  confidence: ConfidenceLevel;
}

export function X2Panel({ prescriptions, confidence }: X2PanelProps) {
  // Status is client-side working state — it is a user annotation, not measured data.
  const [statuses, setStatuses] = useState<Record<string, PrescriptionStatus>>({});
  const [sort, setSort] = useState<SortState>({ key: 'priority', dir: 'desc' });
  const [dualFilter, setDualFilter] = useState<DualFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const withStatus = useMemo(
    () => prescriptions.map((p) => ({ ...p, status: statuses[p.id] ?? p.status })),
    [prescriptions, statuses],
  );

  const visible = useMemo(() => {
    const filtered = withStatus.filter((p) => {
      if (dualFilter === 'yes' && !p.dualEngine) return false;
      if (dualFilter === 'no' && p.dualEngine) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = sortValue(a, sort.key);
      const bv = sortValue(b, sort.key);
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv), 'zh-Hans-CN', { numeric: true }) * dir;
    });
  }, [withStatus, dualFilter, statusFilter, sort]);

  const toggleSort = useCallback((key: SortKey) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'priority' ? 'desc' : 'asc' },
    );
  }, []);

  // Export exactly what is on screen — filters and edited statuses included.
  const exportCsv = useCallback(() => {
    const csv = prescriptionsToCsv(visible);
    const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'visibility-os-处方清单.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [visible]);

  const columns: { key: SortKey; label: string; align?: 'right' | 'center' }[] = [
    { key: 'action', label: '动作' },
    { key: 'targetSurface', label: '目标 surface' },
    { key: 'sourceModules', label: '来源模块' },
    { key: 'priority', label: '优先级', align: 'right' },
    { key: 'dualEngine', label: '双引擎', align: 'center' },
  ];

  return (
    <PanelSection
      moduleId="X2"
      anchorId="x2"
      title="处方清单 · 本周可动手"
      confidence={confidence}
      qualifier="生成器"
      subtitle="所有模块的建议合并、去重、排序后的唯一行动清单。同一 surface 被多个模块指到会获得收敛加权。"
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          margin: '10px 0 4px',
          fontSize: 11.5,
          color: COLORS.sub,
        }}
      >
        <label>
          双引擎{' '}
          <select
            value={dualFilter}
            onChange={(e) => setDualFilter(e.target.value as DualFilter)}
            style={selectStyle}
          >
            <option value="all">全部</option>
            <option value="yes">仅双引擎</option>
            <option value="no">仅单引擎</option>
          </select>
        </label>
        <label>
          状态{' '}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            style={selectStyle}
          >
            <option value="all">全部</option>
            {STATUS_ORDER.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <span>
          {visible.length} / {prescriptions.length} 条
        </span>
        <button
          type="button"
          onClick={exportCsv}
          disabled={visible.length === 0}
          style={{
            marginLeft: 'auto',
            fontFamily: 'inherit',
            fontSize: 11.5,
            fontWeight: 700,
            color: '#fff',
            background: COLORS.blue,
            border: 'none',
            borderRadius: 8,
            padding: '5px 13px',
            cursor: visible.length === 0 ? 'not-allowed' : 'pointer',
            opacity: visible.length === 0 ? 0.5 : 1,
          }}
        >
          导出 CSV
        </button>
      </div>

      {prescriptions.length === 0 ? (
        <EmptyState reason="本轮没有任何模块产出建议，处方清单为空" />
      ) : visible.length === 0 ? (
        <EmptyState reason="当前筛选条件下没有匹配的处方，放宽筛选可看到全部" height={90} />
      ) : (
        <table className="presc">
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  style={{ textAlign: c.align ?? 'left' }}
                  // Keep the implicit `columnheader` role — it is what supports
                  // aria-sort; a `button` role would drop the sort semantics.
                  tabIndex={0}
                  aria-sort={
                    sort.key === c.key
                      ? sort.dir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                  onClick={() => toggleSort(c.key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleSort(c.key);
                    }
                  }}
                >
                  {c.label}
                  {sort.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : null}
                </th>
              ))}
              <th scope="col" style={{ cursor: 'default' }}>
                支撑证据
              </th>
              <th
                scope="col"
                tabIndex={0}
                aria-sort={
                  sort.key === 'status'
                    ? sort.dir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                }
                onClick={() => toggleSort('status')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleSort('status');
                  }
                }}
              >
                状态{sort.key === 'status' ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : null}
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.id}>
                <td>{p.action}</td>
                <td>{p.targetSurface ?? '—'}</td>
                <td className="mid" style={{ fontSize: 11.5 }}>
                  {p.sourceModules.join('+').toUpperCase()}
                </td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{p.priority}</td>
                <td style={{ textAlign: 'center' }}>
                  {p.dualEngine ? <Pill variant="b">双引擎</Pill> : <Pill variant="k">单</Pill>}
                </td>
                <td style={{ color: COLORS.sub, fontSize: 11.5 }}>{p.evidence ?? '—'}</td>
                <td>
                  <select
                    value={p.status}
                    aria-label={`${p.action} 的状态`}
                    onChange={(e) =>
                      setStatuses((prev) => ({
                        ...prev,
                        [p.id]: e.target.value as PrescriptionStatus,
                      }))
                    }
                    style={selectStyle}
                  >
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Note>
        优先级 = 来源模块给出的原始分 ×（1 + 0.25 ×(收敛模块数 − 1)）。状态为本地标注，
        不参与任何指标计算，导出 CSV 反映当前筛选与状态。
      </Note>
    </PanelSection>
  );
}

export default X2Panel;
