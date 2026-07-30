'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  DiagnosisCard,
  EmptyState,
  ErrorState,
  LineChart,
  Note,
  Pill,
  SiteNav,
  Skeleton,
} from '@/components/ui';
import { COLORS } from '@/lib/tokens';

/**
 * Cross-run trends (US5.2).
 *
 * Three honest states, because a trend page has three genuinely different
 * failure modes and collapsing them would misrepresent all of them:
 *
 *  1. 503 — no database. Trends are a function of history; without persistence
 *     there is nothing to compare, so we say what to configure rather than
 *     rendering an empty chart frame.
 *  2. `comparable: false` — the config has run once. One point is not a trend.
 *     We show the API's own note and draw NO line, because a single-point line
 *     chart reads as a flat trend, which is a claim the data cannot support.
 *  3. `comparable: true` — draw the series and list the alerts.
 */

interface TrendPoint {
  runId: string;
  createdAt: string;
  value: number | null;
}

interface TrendSeries {
  moduleId: string;
  key: string;
  label: string;
  unit: 'score' | 'rate';
  points: TrendPoint[];
}

interface TrendAlert {
  severity: 'warn' | 'critical';
  title: string;
  detail: string;
}

interface RecentRun {
  id: string;
  status: string;
  createdAt: string;
}

interface TrendsResponse {
  configId: string;
  runCount: number;
  comparable: boolean;
  note: string | null;
  series: TrendSeries[];
  alerts: TrendAlert[];
  recentRuns: RecentRun[];
}

interface TrendsError {
  error: string;
  reason?: string;
  hint?: string;
}

type LoadState =
  | { kind: 'loading' }
  /** 503 — persistence absent. */
  | { kind: 'noPersistence'; body: TrendsError }
  /** 4xx / transport failure. */
  | { kind: 'error'; message: string }
  | { kind: 'ok'; body: TrendsResponse };

/** Rates are stored 0–1; scores are already absolute. */
function formatValue(unit: TrendSeries['unit'], v: number): string {
  return unit === 'rate' ? `${(v * 100).toFixed(0)}%` : v.toFixed(1);
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : `${d.getMonth() + 1}/${d.getDate()}`;
}

function TrendsBody() {
  const params = useSearchParams();
  const configId = params.get('configId');
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  // An absent configId is derived straight from the URL below, never stored —
  // it is not a load outcome, so it must not round-trip through an effect.
  useEffect(() => {
    if (!configId) return;

    let cancelled = false;

    (async () => {
      try {
        // Reset inside the async body, not synchronously in the effect: on mount
        // the initial state is already `loading`, and on a configId change this
        // clears the previous config's result before the new one lands.
        setState({ kind: 'loading' });
        const res = await fetch(
          `/api/trends?configId=${encodeURIComponent(configId)}`,
        );
        const json: unknown = await res.json();
        if (cancelled) return;

        if (res.status === 503) {
          setState({ kind: 'noPersistence', body: json as TrendsError });
          return;
        }
        if (!res.ok) {
          const e = json as TrendsError;
          setState({
            kind: 'error',
            message: e.error ?? `请求失败 (HTTP ${res.status})`,
          });
          return;
        }
        setState({ kind: 'ok', body: json as TrendsResponse });
      } catch (e) {
        if (cancelled) return;
        setState({
          kind: 'error',
          message: e instanceof Error ? e.message : String(e),
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [configId]);

  return (
    <section className="sec" id="trends">
      <div className="sechd">
        <span className="mid">T1</span>
        <h2>跨 Run 趋势与告警</h2>
      </div>
      <div className="subtitle">
        同一份配置的多轮运行环比。趋势至少需要 2 轮同配置运行才成立——一轮数据画不出趋势线。
      </div>

      {!configId ? (
        <EmptyState
          title="缺少 configId"
          reason="趋势按配置聚合，需要 ?configId=… 指定要看哪份配置的历史。持久化一次运行即可拿到 configId：POST /api/runs/persist 会返回它，随后访问 /trends?configId=<返回的 configId>。"
        />
      ) : null}

      {configId && state.kind === 'loading' ? <Skeleton /> : null}

      {state.kind === 'noPersistence' ? (
        <EmptyState
          title={state.body.error}
          reason={`${state.body.reason ?? '数据库不可用'}｜${
            state.body.hint ?? '跨 Run 趋势依赖历史运行记录'
          }｜需配置 DATABASE_URL 指向可用的 Postgres，并先通过 POST /api/runs/persist 落库至少 2 轮同配置运行。`}
        />
      ) : null}

      {state.kind === 'error' ? <ErrorState reason={state.message} /> : null}

      {state.kind === 'ok' ? (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '10px 0' }}>
            <Pill variant="b">configId {state.body.configId}</Pill>
            <Pill variant={state.body.comparable ? 'g' : 'a'}>
              {state.body.runCount} 轮运行
            </Pill>
          </div>

          {!state.body.comparable ? (
            /* One run. Rendering a chart here would draw a single point that
               reads as a flat line — a trend claim the data cannot support. */
            <DiagnosisCard tone="warn" title="趋势不成立">
              <p>{state.body.note ?? '运行轮次不足，趋势不可计算。'}</p>
            </DiagnosisCard>
          ) : (
            <>
              {state.body.alerts.length > 0 ? (
                <>
                  <h4>告警</h4>
                  {state.body.alerts.map((a) => (
                    <DiagnosisCard
                      key={a.title}
                      // Severity drives the tone — critical alerts must not read
                      // like informational ones.
                      tone={a.severity === 'critical' ? 'warn' : 'info'}
                      title={a.title}
                      style={
                        a.severity === 'critical'
                          ? { borderLeft: `3px solid ${COLORS.red}` }
                          : undefined
                      }
                    >
                      <p>{a.detail}</p>
                    </DiagnosisCard>
                  ))}
                </>
              ) : (
                <Note>本轮未触发任何告警阈值。</Note>
              )}

              <h4>指标趋势</h4>
              {state.body.series.map((s) => {
                const pts = s.points.filter((p) => p.value != null);
                return (
                  <div key={`${s.moduleId}-${s.key}`}>
                    <h5>
                      <span className="mid">{s.moduleId.toUpperCase()}</span> {s.label}
                    </h5>
                    {pts.length < 2 ? (
                      <EmptyState
                        reason={`${s.label} 只有 ${pts.length} 个有效数据点，不足以环比——该指标在部分运行中未采集。`}
                        height={200}
                      />
                    ) : (
                      <LineChart
                        data={s.points.map((p) => ({
                          label: shortDate(p.createdAt),
                          value: p.value,
                        }))}
                        series={[{ key: 'value', name: s.label, isOwnBrand: true }]}
                        valueFormat={(v) => formatValue(s.unit, v)}
                        ariaLabel={`${s.label} 的跨 Run 趋势`}
                        dataTableToggle={{
                          columns: [
                            { key: 'label', label: '运行时间' },
                            { key: 'value', label: s.label, align: 'right' },
                          ],
                          rows: s.points.map((p) => ({
                            label: shortDate(p.createdAt),
                            value:
                              p.value == null ? '未采集' : formatValue(s.unit, p.value),
                          })),
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </>
          )}

          <h4>最近运行</h4>
          {state.body.recentRuns.length === 0 ? (
            <EmptyState reason="尚无落库的运行记录" height={80} />
          ) : (
            <table className="presc">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>状态</th>
                  <th>时间</th>
                </tr>
              </thead>
              <tbody>
                {state.body.recentRuns.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>
                      <Pill variant={r.status === 'ok' ? 'g' : 'k'}>{r.status}</Pill>
                    </td>
                    <td>{r.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}

      <Note>
        趋势按 configId 聚合，只比较同一份配置的运行——换了问题集或竞品集的两轮运行不同口径，环比无意义。
        告警阈值：AI 提及率环比下降超过 10 ppt 记为 critical。
        指标值为 null 的运行点不参与环比，也不以 0 代替。
      </Note>
    </section>
  );
}

export default function TrendsPage() {
  return (
    <>
      <SiteNav />
      <div className="layout">
        <main>
          {/* useSearchParams needs a Suspense boundary under App Router. */}
          <Suspense fallback={<Skeleton />}>
            <TrendsBody />
          </Suspense>
        </main>
      </div>
    </>
  );
}
