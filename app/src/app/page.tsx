import { AppShell } from '@/components/ui';
import { PageHeader } from '@/components/ui/PageHeader';
import { OverviewPanel } from '@/components/panels';
import {
  ModuleCoverageCard,
  type ModuleCoverageRow,
} from '@/components/panels/ModuleCoverageCard';
import { TopPrescriptionsCard } from '@/components/panels/TopPrescriptionsCard';
import { panelConfidence } from '@/components/panels/types';
import { MODULE_TITLES, NAV_SECTIONS, pageForModule } from '@/lib/nav';
import { getSampleRun } from '@/lib/orchestrator/demo-run';

export const metadata = { title: '总览 — Visibility·OS' };

/**
 * Landing page.
 *
 * Previously this rendered all seventeen panels on one scroll. That made the
 * entry point the heaviest page in the app and gave a first-time visitor no
 * ordering — every module shouted at equal volume. It is now a genuine
 * overview: the headline numbers, the five things to actually do, and an honest
 * statement of what this run did and did not collect. The analysis itself lives
 * on the routes that own it, reachable from the coverage table below.
 */
export default async function Home() {
  const { config, modules, prescriptions, isSample } = await getSampleRun();

  const m1 = modules.get('m1');
  const overviewConfidence = panelConfidence(m1);

  const coverage: ModuleCoverageRow[] = [...modules.entries()].map(
    ([moduleId, result]) => {
      // Resolved here, on the server: `pageForModule` is a function and cannot
      // cross into a client component, so only its plain href result does.
      const owner = pageForModule(moduleId);
      return {
        moduleId,
        title: MODULE_TITLES[moduleId] ?? moduleId.toUpperCase(),
        collected: !result.notCollected,
        reason: result.notCollected?.reason ?? null,
        metricCount: result.metrics.length,
        findingCount: result.findings.length,
        href: owner ? `${owner.href}?tab=${owner.tab}` : null,
      };
    },
  );

  const navSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.map((item) =>
      item.href === '/prescriptions'
        ? { ...item, badge: prescriptions.length }
        : item,
    ),
  }));

  return (
    <AppShell
      navSections={navSections}
      projectName={config.brand.name}
      headerActions={
        <>
          <span className="chip">{config.brand.name}</span>
          <span className="chip">{config.category.name}</span>
          <span className="chip">{config.category.market}</span>
          {isSample ? <span className="sample">样例数据 SAMPLE</span> : null}
          <button type="button" className="btn btn-dark">
            导出
          </button>
        </>
      }
    >
      <PageHeader
        title="总览"
        subtitle={`${config.brand.name} · ${config.category.name} / ${config.category.market} —— 本轮的核心指标、优先行动与采集覆盖。`}
      />

      <OverviewPanel
        bare
        config={config}
        m1={m1}
        m2={modules.get('m2')}
        m3={modules.get('m3')}
        x1={modules.get('x1')}
      />

      <TopPrescriptionsCard
        prescriptions={prescriptions}
        confidence={overviewConfidence}
      />

      <ModuleCoverageCard rows={coverage} confidence={overviewConfidence} />
    </AppShell>
  );
}
