import Link from 'next/link';
import { Note, Pill, SiteNav } from '@/components/ui';
import { DEMO_CONFIG } from '@/lib/config/demo';
import { validateConfig } from '@/lib/config/schema';

export const metadata = {
  title: '配置列表 — Visibility·OS',
};

/**
 * Config list.
 *
 * There is no persistence layer wired yet, so this deliberately shows exactly
 * one entry — the in-repo DEMO_CONFIG — rather than an invented list. The
 * Drizzle schema in src/lib/db/schema.ts defines the `config` table, but
 * nothing reads or writes it at runtime.
 */
export default function ConfigsPage() {
  const validation = validateConfig(DEMO_CONFIG);
  const cfg = DEMO_CONFIG;

  return (
    <SiteNav
      trailing="样例数据 SAMPLE"
      title="配置库"
      subtitle="L1 定义层配置。持久化尚未接通，因此这里只有仓库内置的那一份。"
    >
          <section className="sec">
            <div className="sechd">
              <span className="mid">L1</span>
              <h2>配置列表</h2>
            </div>
            <div className="subtitle">L1 定义层配置。每份配置定义一次 Run 的全部输入。</div>

            <div style={{ margin: '12px 0' }}>
              <Link
                href="/configs/new"
                className="pill p-b"
                style={{ textDecoration: 'none' }}
              >
                + 新建配置
              </Link>
            </div>

            <table>
              <thead>
                <tr>
                  <th>配置</th>
                  <th>品牌</th>
                  <th>品类 / 市场</th>
                  <th>问题数</th>
                  <th>竞品数</th>
                  <th>引擎数</th>
                  <th>校验</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{cfg.meta.run_id ?? 'demo'}</td>
                  <td>{cfg.brand.name}</td>
                  <td>
                    {cfg.category.name} / {cfg.category.market}
                  </td>
                  <td>{cfg.question_set.length}</td>
                  <td>{cfg.competitors.length}</td>
                  <td>{cfg.ai_engines.length}</td>
                  <td>
                    {validation.ok ? (
                      <Pill variant="g">通过</Pill>
                    ) : (
                      <Pill variant="r">不通过</Pill>
                    )}
                  </td>
                  <td>
                    <Pill variant="k">内置样例</Pill>
                  </td>
                </tr>
              </tbody>
            </table>

            <Note>
              这里只有一条记录，因为它就是仓库里内置的 DEMO_CONFIG
              （src/lib/config/demo.ts），不是数据库查询结果。
            </Note>
          </section>

          <section className="sec">
            <div className="sechd">
              <span className="mid">TODO</span>
              <h2>持久化尚未接通</h2>
            </div>
            <div className="diag info">
              <div className="t">向导保存的配置目前不会落库</div>
              <div>
                src/lib/db/schema.ts 里已经用 Drizzle 定义了 <code>config</code> /{' '}
                <code>run</code> / <code>metric</code> 等表，但运行时还没有任何代码读写
                Postgres。因此：
              </div>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                <li>本页列出的不是数据库中的配置，而是内置样例，只有一条。</li>
                <li>
                  在 <Link href="/configs/new">新建配置</Link> 里填写的内容只存在于浏览器内存，
                  刷新即丢失。
                </li>
                <li>「保存并发起 Run」只发起 Run，不保存配置。</li>
              </ul>
            </div>
            <Note>接通持久化后，本页才会变成真正的配置列表（含创建时间、版本与历史 Run）。</Note>
          </section>
    </SiteNav>
  );
}
