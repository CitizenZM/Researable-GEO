import { AnalyticsPage } from '@/components/ui/AnalyticsPage';
import { M14Panel } from '@/components/panels';
import { getSampleRun } from '@/lib/orchestrator/demo-run';
import type { PageSpec } from '@/lib/nav';

/**
 * Capability map — which of the declared modules actually ran this time.
 *
 * It reads `modules.keys()` from the run rather than a hardcoded roster, so a
 * module that silently stops registering shows up as missing instead of being
 * quietly claimed as shipped.
 */
const SPEC: PageSpec = {
  href: '/capabilities',
  title: '能力全景',
  subtitle: '本轮实际注册并执行的模块，对照完整能力清单——未实现的能力不会被算作已交付。',
  tabs: [],
};

export const metadata = { title: '能力全景 — Visibility·OS' };

export default async function CapabilitiesPage() {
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
      <M14Panel availableModuleIds={[...modules.keys()]} />
    </AnalyticsPage>
  );
}
