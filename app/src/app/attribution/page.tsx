import { AnalyticsPage, resolveTab } from '@/components/ui/AnalyticsPage';
import { renderModulePanel } from '@/components/panels/renderModule';
import { PAGES } from '@/lib/nav';
import { getSampleRun } from '@/lib/orchestrator/demo-run';

const SPEC = PAGES['/attribution'];

export const metadata = { title: `${SPEC.title} — Visibility·OS` };

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function Page({ searchParams }: PageProps) {
  const { tab } = await searchParams;
  const { config, modules, prescriptions, isSample } = await getSampleRun();
  const activeTabId = resolveTab(SPEC, tab);
  const active = SPEC.tabs.find((t) => t.id === activeTabId) ?? SPEC.tabs[0];

  return (
    <AnalyticsPage
      spec={SPEC}
      activeTabId={activeTabId}
      prescriptionCount={prescriptions.length}
      brandName={config.brand.name}
      categoryName={config.category.name}
      market={config.category.market}
      isSample={isSample}
    >
      {active.modules.map((id) => renderModulePanel(id, modules, config))}
    </AnalyticsPage>
  );
}
