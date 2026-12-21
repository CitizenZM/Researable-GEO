import { AnalyticsPage } from '@/components/ui/AnalyticsPage';
import { X2Panel } from '@/components/panels';
import { panelConfidence } from '@/components/panels/types';
import { getSampleRun } from '@/lib/orchestrator/demo-run';
import type { PageSpec } from '@/lib/nav';

/**
 * Prescriptions get a route of their own because they are the only page a user
 * acts *from*. On the old scroll they sat below thirteen analysis sections,
 * which is the wrong end of the document for the one list that produces work.
 */
const SPEC: PageSpec = {
  href: '/prescriptions',
  title: '处方清单',
  subtitle: '跨模块合并去重后的行动项，按优先级排序；证据列指向支撑它的模块。',
  tabs: [],
};

export const metadata = { title: '处方清单 — Visibility·OS' };

export default async function PrescriptionsPage() {
  const { config, modules, prescriptions, isSample } = await getSampleRun();

  return (
    <AnalyticsPage
      spec={SPEC}
      activeTabId=""
      prescriptionCount={prescriptions.length}
      brandName={config.brand.name}
      categoryName={config.category.name}
      market={config.category.market}
      isSample={isSample}
    >
      {/* Prescriptions are only as trustworthy as the modules that produced
          them — M1 anchors the confidence label rather than the list claiming
          a provenance of its own. */}
      <X2Panel
        prescriptions={prescriptions}
        confidence={panelConfidence(modules.get('m1'))}
      />
    </AnalyticsPage>
  );
}
