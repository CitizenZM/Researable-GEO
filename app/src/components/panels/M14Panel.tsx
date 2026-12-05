'use client';

import { Note, PanelSection } from '@/components/ui';
import { COLORS } from '@/lib/tokens';

/** The full 14-module registry. `implemented` drives `.on` vs `.off` + 🔒. */
interface Capability {
  id: string;
  name: string;
}

/** Every dimension the spec defines, implemented or not. */
const ALL_CAPABILITIES: Capability[] = [
  { id: 'M1', name: 'GEO / AI 可见度' },
  { id: 'M2', name: '心智词覆盖分层' },
  { id: 'M3', name: '竞品可见度对比' },
  { id: 'M4', name: '信源结构分析' },
  { id: 'M5', name: 'PR 投放量与结构' },
  { id: 'M6', name: '滞后相关归因' },
  { id: 'M7', name: '达人与社区腿' },
  { id: 'M8', name: '竞品对打战役' },
  { id: 'M9', name: '竞品数据清洗' },
  { id: 'M10', name: '语义战场分析' },
  { id: 'M11', name: '电商实测 + VOC' },
  { id: 'M12', name: 'SEO 关键词战场' },
  { id: 'M13', name: '社区 & 视频 surface' },
  { id: 'X1', name: '跨模块诊断引擎' },
  { id: 'X2', name: '处方生成器' },
];

export interface M14PanelProps {
  /**
   * Module ids the run actually produced. Deriving 已交付 from the run itself
   * keeps this panel honest — a hardcoded flag drifts the moment a module
   * lands or breaks, and this panel's whole purpose is to state what exists.
   */
  availableModuleIds: string[];
}

export function M14Panel({ availableModuleIds }: M14PanelProps) {
  // X2 has no module id of its own — it is the prescription generator that
  // runs over every module's suggestions, so it ships whenever the engine does.
  const present = new Set(availableModuleIds.map((id) => id.toUpperCase()));
  if (present.size > 0) present.add('X2');

  const capabilities = ALL_CAPABILITIES.map((c) => ({
    ...c,
    implemented: present.has(c.id),
  }));
  const on = capabilities.filter((c) => c.implemented).length;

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
        {capabilities.map((c) => (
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
        本轮已实现 {on} / {ALL_CAPABILITIES.length} 个模块。灰色模块所需的采集源本轮未接入，
        因此其面板不会渲染任何数字 — 缺数据时显示缺口说明，而不是 0。
      </Note>
    </PanelSection>
  );
}

export default M14Panel;
