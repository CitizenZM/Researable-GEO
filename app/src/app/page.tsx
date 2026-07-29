import { AppShell, type NavGroup } from '@/components/ui';
import {
  M1Panel,
  M2Panel,
  M3Panel,
  M4Panel,
  M9Panel,
  M12Panel,
  M13Panel,
  M14Panel,
  OverviewPanel,
  X1Panel,
  X2Panel,
} from '@/components/panels';
import { panelConfidence } from '@/components/panels/types';
import { getSampleRun } from '@/lib/orchestrator/demo-run';

const NAV_GROUPS: NavGroup[] = [
  {
    label: '概览',
    items: [{ id: 'overview', label: '总览' }],
  },
  {
    label: 'AI & 心智',
    items: [
      { id: 'm1', mid: 'M1', label: 'GEO/AI可见度' },
      { id: 'm2', mid: 'M2', label: '心智词覆盖分层' },
      { id: 'm3', mid: 'M3', label: '竞品可见度对比' },
      { id: 'm4', mid: 'M4', label: '信源结构分析' },
    ],
  },
  {
    label: '语义 & 电商',
    items: [{ id: 'm9', mid: 'M9', label: '竞品数据清洗' }],
  },
  {
    label: '搜索 & 社区',
    items: [
      { id: 'm12', mid: 'M12', label: 'SEO关键词战场' },
      { id: 'm13', mid: 'M13', label: '社区&视频surface' },
    ],
  },
  {
    label: '综合层',
    items: [
      { id: 'x1', mid: 'X1', label: '跨模块诊断引擎' },
      { id: 'x2', mid: 'X2', label: '处方清单' },
      { id: 'm14', mid: 'M14', label: '能力全景' },
    ],
  },
];

export default async function Home() {
  const run = await getSampleRun();
  const { config, modules, prescriptions, isSample } = run;

  const m1 = modules.get('m1');
  const m2 = modules.get('m2');
  const m3 = modules.get('m3');
  const m4 = modules.get('m4');
  const m9 = modules.get('m9');
  const m12 = modules.get('m12');
  const m13 = modules.get('m13');
  const x1 = modules.get('x1');

  return (
    <AppShell
      navGroups={NAV_GROUPS}
      logo={
        <>
          Visibility<span>·</span>OS
        </>
      }
      topbarControls={
        <>
          <span className="chip">{config.brand.name}</span>
          <span className="chip">{config.category.name}</span>
          <span className="chip">{config.category.market}</span>
        </>
      }
      sampleBadge={isSample ? '样例数据 SAMPLE' : undefined}
    >
      <OverviewPanel config={config} m1={m1} m2={m2} m3={m3} x1={x1} />
      <M1Panel module={m1} />
      <M2Panel module={m2} />
      <M3Panel module={m3} />
      <M4Panel module={m4} />
      <M9Panel module={m9} />
      <M12Panel module={m12} />
      <M13Panel module={m13} />
      <X1Panel module={x1} />
      {/* Prescriptions are only as trustworthy as the modules that produced them. */}
      <X2Panel prescriptions={prescriptions} confidence={panelConfidence(m1)} />
      <M14Panel availableModuleIds={[...modules.keys()]} />
    </AppShell>
  );
}
