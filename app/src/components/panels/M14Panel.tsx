'use client';

import { Note, PanelSection } from '@/components/ui';
import { COLORS } from '@/lib/tokens';

/** The full 14-module registry. `implemented` drives `.on` vs `.off` + 🔒. */
interface Capability {
  id: string;
  name: string;
  implemented: boolean;
}

export const CAPABILITIES: Capability[] = [
  { id: 'M1', name: 'GEO / AI 可见度', implemented: true },
  { id: 'M2', name: '心智词覆盖分层', implemented: true },
  { id: 'M3', name: '竞品可见度对比', implemented: true },
  { id: 'M4', name: '信源结构分析', implemented: false },
  { id: 'M5', name: 'PR 投放量与结构', implemented: false },
  { id: 'M6', name: '滞后相关归因', implemented: false },
  { id: 'M7', name: '达人与社区腿', implemented: false },
  { id: 'M8', name: '竞品对打战役', implemented: false },
  { id: 'M9', name: '竞品数据清洗', implemented: false },
  { id: 'M10', name: '语义战场分析', implemented: false },
  { id: 'M11', name: '电商实测 + VOC', implemented: false },
  { id: 'M12', name: 'SEO 关键词战场', implemented: false },
  { id: 'M13', name: '社区 & 视频 surface', implemented: false },
  { id: 'X1', name: '跨模块诊断引擎', implemented: true },
  { id: 'X2', name: '处方生成器', implemented: true },
];

export function M14Panel() {
  const on = CAPABILITIES.filter((c) => c.implemented).length;

  return (
    <PanelSection
      moduleId="M14"
      anchorId="m14"
      title="能力全景 / 模块注册表"
      // The registry is system metadata, not a measurement — it is 真实 by construction.
      confidence="real"
      qualifier="元数据"
      subtitle="新增一个报告维度 = 注册一个 Module。未实现的模块不产出占位数字，只标为可解锁。"
    >
      <div className="capgrid">
        {CAPABILITIES.map((c) => (
          <div key={c.id} className={c.implemented ? 'cap on' : 'cap off'}>
            <div className="mid" style={{ fontSize: 10.5, color: COLORS.sub }}>
              {c.id}
            </div>
            <div style={{ fontWeight: 600 }}>{c.name}</div>
            <div
              className="s"
              style={{ color: c.implemented ? COLORS.green : COLORS.muted }}
            >
              {c.implemented ? '已实现' : '🔒 可解锁'}
            </div>
          </div>
        ))}
      </div>
      <Note>
        本轮已实现 {on} / {CAPABILITIES.length} 个模块。灰色模块所需的采集源本轮未接入，
        因此其面板不会渲染任何数字 — 缺数据时显示缺口说明，而不是 0。
      </Note>
    </PanelSection>
  );
}

export default M14Panel;
