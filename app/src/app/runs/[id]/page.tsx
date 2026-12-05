import Link from 'next/link';
import { EmptyState, Note, Pill, SiteNav } from '@/components/ui';
import { getSampleRun } from '@/lib/orchestrator/demo-run';

interface PageProps {
  params: Promise<{ id: string }>;
}

/**
 * Run status page.
 *
 * Only `sample` resolves, because runs are not persisted — see the Note below.
 * Any other id renders an EmptyState that says why, rather than a fake status.
 */
export default async function RunPage({ params }: PageProps) {
  const { id } = await params;

  if (id !== 'sample') {
    return (
      <SiteNav
        title={`Run ${id}`}
        subtitle="Run 结果尚未持久化，因此除内置样例外的任何 Run ID 都无法回看。"
      >
            <section className="sec">
              <div className="sechd">
                <span className="mid">RUN</span>
                <h2>Run {id}</h2>
              </div>
              <EmptyState
                title="查不到这次 Run"
                reason="Run 结果尚未持久化——本系统还没有把 Run 写入 Postgres，因此除内置样例外的任何 Run ID 都无法回看。"
                height={160}
                cta={
                  <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                    <Link href="/runs/sample">查看样例 Run</Link>
                    <Link href="/">返回报告</Link>
                  </div>
                }
              />
              <Note>
                src/lib/db/schema.ts 已定义 <code>run</code> / <code>metric</code> /{' '}
                <code>finding</code> 等表，但运行时没有写库代码。POST /api/runs
                会实时执行并直接返回结果，不落库。
              </Note>
            </section>
      </SiteNav>
    );
  }

  const run = await getSampleRun();
  const moduleEntries = [...run.modules.entries()];
  const metricCount = moduleEntries.reduce((sum, [, r]) => sum + r.metrics.length, 0);
  const notCollected = moduleEntries.filter(([, r]) => r.notCollected);

  return (
    <SiteNav
      trailing="样例数据 SAMPLE"
      title={`Run ${run.runId}`}
      subtitle={`${run.config.brand.name} · ${run.config.category.name} / ${run.config.category.market} —— 模块执行情况与未采集说明。`}
    >
          <section className="sec">
            <div className="sechd">
              <span className="mid">RUN</span>
              <h2>{run.runId}</h2>
              <Pill variant="g">已完成</Pill>
            </div>
            <div className="subtitle">
              {run.config.brand.name} · {run.config.category.name} /{' '}
              {run.config.category.market}
            </div>

            <div className="kpi">
              <div className="c bl">
                <div className="l">模块数</div>
                <div className="n">{moduleEntries.length}</div>
              </div>
              <div className="c">
                <div className="l">指标数</div>
                <div className="n">{metricCount}</div>
              </div>
              <div className="c br">
                <div className="l">处方数</div>
                <div className="n">{run.prescriptions.length}</div>
              </div>
              <div className="c am">
                <div className="l">未采集模块</div>
                <div className="n">{notCollected.length}</div>
              </div>
              <div className="c">
                <div className="l">原始记录</div>
                <div className="n">{run.rawRecords.length}</div>
              </div>
            </div>

            <Note>
              所有指标均由真实分析管线计算，但输入是合成的 AI
              回答，因此置信标签一律为 sample，不可作为真实可见度结论。
            </Note>

            <div style={{ marginTop: 12 }}>
              <Link href="/">查看完整报告 →</Link>
            </div>
          </section>

          <section className="sec">
            <div className="sechd">
              <span className="mid">MOD</span>
              <h2>模块执行情况</h2>
            </div>
            <table>
              <thead>
                <tr>
                  <th>模块</th>
                  <th>指标数</th>
                  <th>发现数</th>
                  <th>建议数</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {moduleEntries.map(([moduleId, result]) => (
                  <tr key={moduleId}>
                    <td style={{ fontFamily: 'var(--mono)' }}>{moduleId.toUpperCase()}</td>
                    <td>{result.metrics.length}</td>
                    <td>{result.findings.length}</td>
                    <td>{result.suggestions.length}</td>
                    <td>
                      {result.notCollected ? (
                        <Pill variant="a" title={result.notCollected.reason}>
                          未采集
                        </Pill>
                      ) : (
                        <Pill variant="g">已分析</Pill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {notCollected.length > 0 ? (
            <section className="sec">
              <div className="sechd">
                <span className="mid">WARN</span>
                <h2>未采集说明</h2>
              </div>
              {notCollected.map(([moduleId, result]) => (
                <div className="diag warn" key={moduleId} style={{ marginBottom: 8 }}>
                  <div className="t">{moduleId.toUpperCase()}</div>
                  <div>{result.notCollected?.reason}</div>
                </div>
              ))}
              <Note>未采集的模块不会补 0，也不会给出结论——缺失就是缺失。</Note>
            </section>
          ) : null}
    </SiteNav>
  );
}
