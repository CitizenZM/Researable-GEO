'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Note, Pill, SiteNav } from '@/components/ui';
import {
  FUNNEL_LAYERS,
  INTENT_TYPES,
  KEYWORD_INTENTS,
  validateConfig,
  type ValidationIssue,
} from '@/lib/config/schema';
import {
  Field,
  ListInput,
  Repeater,
  RepeaterItem,
  SelectInput,
  TextInput,
  buttonStyle,
} from './fields';
import {
  demoDraft,
  emptyAiEngine,
  emptyCompetitor,
  emptyDraft,
  emptyKeyword,
  emptyMindword,
  emptyQuestion,
  emptySku,
  stepForPath,
  toConfig,
  type ConfigDraft,
} from './draft';

const STEPS = [
  '品牌',
  '竞品',
  '品类 & 市场',
  '心智词表',
  '问题 & 关键词',
  '渠道 & 引擎 & 权重',
] as const;

const BRAND_TIERS = ['flagship', 'mid', 'entry', 'vertical'] as const;
const COMPETITOR_TIERS = ['flagship', 'mid', 'vertical', 'substitute'] as const;
const ENGINE_TYPES = ['web_retrieval', 'training_knowledge'] as const;
const COLLECTORS = ['api', 'browser', 'web_search_approx'] as const;
const VOLUME_CONFIDENCE = ['real', 'estimated'] as const;

/** POST /api/runs response, in the shapes the route can actually return. */
interface RunOk {
  runId: string;
  status: string;
  warnings: string[];
  durationMs: number;
  rawRecordCount: number;
}
interface RunErr {
  error: string;
  hint?: string;
  detail?: string;
  issues?: ValidationIssue[];
}

type SubmitState =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'ok'; body: RunOk }
  | { kind: 'no-key'; body: RunErr }
  | { kind: 'error'; status: number; body: RunErr };

export default function NewConfigPage() {
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<ConfigDraft>(emptyDraft);
  const [showJson, setShowJson] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submit, setSubmit] = useState<SubmitState>({ kind: 'idle' });

  const candidate = useMemo(() => toConfig(draft), [draft]);
  const validation = useMemo(() => validateConfig(candidate), [candidate]);

  // Index issues by schema path so each field can pull its own messages.
  const byPath = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const issue of validation.issues) {
      const list = map.get(issue.path);
      if (list) list.push(issue);
      else map.set(issue.path, [issue]);
    }
    return map;
  }, [validation.issues]);

  // Errors are only surfaced after a Next/submit attempt, so a fresh empty form
  // is not a wall of red before the user has typed anything.
  const errorsFor = (path: string): string[] | undefined => {
    if (!submitted) return undefined;
    const list = byPath.get(path)?.filter((i) => i.severity === 'error');
    return list && list.length > 0 ? list.map((i) => i.message) : undefined;
  };
  const warningsFor = (path: string): string[] | undefined => {
    const list = byPath.get(path)?.filter((i) => i.severity === 'warning');
    return list && list.length > 0 ? list.map((i) => i.message) : undefined;
  };

  const errorCountForStep = (n: number): number =>
    validation.issues.filter(
      (i) => i.severity === 'error' && stepForPath(i.path) === n,
    ).length;

  const update = (fn: (d: ConfigDraft) => ConfigDraft) => setDraft(fn);

  const loadDemo = () => {
    setDraft(demoDraft());
    setSubmit({ kind: 'idle' });
  };

  const goNext = () => {
    setSubmitted(true);
    if (errorCountForStep(step) === 0) {
      setStep((s) => Math.min(STEPS.length, s + 1));
      setSubmitted(false);
    }
  };

  const handleSubmit = async () => {
    setSubmitted(true);
    if (!validation.ok) return;
    setSubmit({ kind: 'running' });
    try {
      const res = await fetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: validation.config }),
      });
      const body: unknown = await res.json();
      if (res.ok) {
        setSubmit({ kind: 'ok', body: body as RunOk });
      } else if (res.status === 503) {
        setSubmit({ kind: 'no-key', body: body as RunErr });
      } else {
        setSubmit({ kind: 'error', status: res.status, body: body as RunErr });
      }
    } catch (e) {
      setSubmit({
        kind: 'error',
        status: 0,
        body: { error: '请求未送达', detail: e instanceof Error ? e.message : String(e) },
      });
    }
  };

  // Referential integrity: questions may only reference taxonomy entries that
  // actually exist, so this is a select rather than free text.
  const mindwordNames = draft.mindword_taxonomy
    .map((m) => m.name.trim())
    .filter((n) => n.length > 0);

  return (
    <>
      <SiteNav />
      <div className="layout">
        <main>
          <section className="sec">
            <div className="sechd">
              <span className="mid">L1</span>
              <h2>新建配置</h2>
            </div>
            <div className="subtitle">
              L1 定义层 — 换品牌/品类只改这份 config，L2–L5 算法零改动。
            </div>

            {/* ---- step indicator ---- */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                margin: '14px 0 4px',
              }}
            >
              {STEPS.map((label, i) => {
                const n = i + 1;
                const current = n === step;
                const done = n < step;
                const bad = submitted && errorCountForStep(n) > 0;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setStep(n)}
                    style={{
                      ...buttonStyle(current ? 'primary' : 'ghost'),
                      borderColor: bad && !current ? 'var(--red)' : undefined,
                      color: bad && !current ? 'var(--red)' : undefined,
                      opacity: done || current ? 1 : 0.75,
                    }}
                    aria-current={current ? 'step' : undefined}
                  >
                    {done ? '✓ ' : `${n}. `}
                    {label}
                    {bad ? ` (${errorCountForStep(n)})` : ''}
                  </button>
                );
              })}
              <button type="button" onClick={loadDemo} style={buttonStyle('ghost')}>
                载入样例配置
              </button>
            </div>

            <Note>
              样例配置来自 DEMO_CONFIG（虚构品牌 Auralis / US TV
              市场），用于快速看到一份合法配置的形状。
            </Note>

            <div style={{ marginTop: 16 }}>
              {step === 1 ? (
                <StepBrand draft={draft} update={update} errorsFor={errorsFor} />
              ) : null}
              {step === 2 ? (
                <StepCompetitors
                  draft={draft}
                  update={update}
                  errorsFor={errorsFor}
                  warningsFor={warningsFor}
                />
              ) : null}
              {step === 3 ? (
                <StepCategory draft={draft} update={update} errorsFor={errorsFor} />
              ) : null}
              {step === 4 ? (
                <StepMindwords draft={draft} update={update} errorsFor={errorsFor} />
              ) : null}
              {step === 5 ? (
                <StepQuestions
                  draft={draft}
                  update={update}
                  errorsFor={errorsFor}
                  warningsFor={warningsFor}
                  mindwordNames={mindwordNames}
                />
              ) : null}
              {step === 6 ? (
                <StepChannels draft={draft} update={update} errorsFor={errorsFor} />
              ) : null}
            </div>

            {/* ---- step controls ---- */}
            <div
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
                marginTop: 18,
                paddingTop: 14,
                borderTop: '1px solid var(--line)',
              }}
            >
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                disabled={step === 1}
                style={{ ...buttonStyle('ghost'), opacity: step === 1 ? 0.5 : 1 }}
              >
                上一步
              </button>
              {step < STEPS.length ? (
                <button type="button" onClick={goNext} style={buttonStyle('primary')}>
                  下一步
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submit.kind === 'running'}
                  style={buttonStyle('primary')}
                >
                  {/* Not "保存并发起" — nothing is persisted yet, and a label
                      that promises saving would be the exact kind of claim this
                      system refuses to make about its own data. */}
                  {submit.kind === 'running' ? '正在发起 Run…' : '发起 Run（不保存配置）'}
                </button>
              )}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                {validation.ok ? (
                  <Pill variant="g">校验通过</Pill>
                ) : (
                  <Pill variant="r">
                    {validation.issues.filter((i) => i.severity === 'error').length} 个错误
                  </Pill>
                )}
                {validation.issues.some((i) => i.severity === 'warning') ? (
                  <Pill variant="a">
                    {validation.issues.filter((i) => i.severity === 'warning').length} 个提醒
                  </Pill>
                ) : null}
              </span>
            </div>

            <SubmitResult state={submit} />
          </section>

          {/* ---- validation summary ---- */}
          {validation.issues.length > 0 ? (
            <section className="sec">
              <div className="sechd">
                <span className="mid">CHK</span>
                <h2>校验结果</h2>
              </div>
              <div className="subtitle">
                错误会阻止发起 Run；提醒不阻止，但会降低分析质量。
              </div>
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 90 }}>级别</th>
                    <th style={{ width: 60 }}>步骤</th>
                    <th style={{ width: 260 }}>字段路径</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {validation.issues.map((issue, i) => (
                    <tr key={`${issue.path}-${i}`}>
                      <td>
                        <Pill variant={issue.severity === 'error' ? 'r' : 'a'}>
                          {issue.severity === 'error' ? '错误' : '提醒'}
                        </Pill>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => setStep(stepForPath(issue.path))}
                          style={buttonStyle('ghost')}
                        >
                          第 {stepForPath(issue.path)} 步
                        </button>
                      </td>
                      <td style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>
                        {issue.path || '(root)'}
                      </td>
                      <td>{issue.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {/* ---- JSON preview ---- */}
          <section className="sec">
            <div className="sechd">
              <span className="mid">JSON</span>
              <h2>配置预览</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              style={buttonStyle('ghost')}
              aria-expanded={showJson}
            >
              {showJson ? '收起 JSON' : '展开 JSON'}
            </button>
            {showJson ? (
              <pre className="flow" style={{ marginTop: 10, maxHeight: 520 }}>
                {JSON.stringify(candidate, null, 2)}
              </pre>
            ) : (
              <Note>这是即将提交给 /api/runs 的对象，展开可逐字段核对。</Note>
            )}
          </section>
        </main>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- submit result

function SubmitResult({ state }: { state: SubmitState }) {
  if (state.kind === 'idle' || state.kind === 'running') return null;

  if (state.kind === 'ok') {
    return (
      <div className="diag ok" style={{ marginTop: 14 }}>
        <div className="t">Run 已完成 · {state.body.runId}</div>
        <div>
          状态 {state.body.status} · 原始记录 {state.body.rawRecordCount} 条 · 耗时{' '}
          {Math.round(state.body.durationMs / 1000)}s
        </div>
        {state.body.warnings.length > 0 ? (
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {state.body.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        ) : null}
        <div style={{ marginTop: 8 }}>
          <Link href={`/runs/${state.body.runId}`}>查看 Run 状态 →</Link>
        </div>
      </div>
    );
  }

  if (state.kind === 'no-key') {
    return (
      <div className="diag info" style={{ marginTop: 14 }}>
        <div className="t">本环境未配置 ANTHROPIC_API_KEY，无法发起真实采集</div>
        <div>
          这不是崩溃，也不是配置错误——配置本身已通过校验。真实 Run
          需要向 AI 引擎逐问采集，因此必须有 API Key。
          {state.body.hint ? ` 服务端提示：${state.body.hint}` : ''}
        </div>
        <div style={{ marginTop: 8 }}>
          <Link href="/">← 先查看样例 Run 报告</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="diag warn" style={{ marginTop: 14 }}>
      <div className="t">
        发起 Run 失败{state.status ? ` · HTTP ${state.status}` : ''}
      </div>
      <div>{state.body.error}</div>
      {state.body.detail ? (
        <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, marginTop: 4 }}>
          {state.body.detail}
        </div>
      ) : null}
      {state.body.issues?.map((i) => (
        <div key={`${i.path}-${i.message}`} style={{ fontSize: 11.5 }}>
          {i.path}: {i.message}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- step props

interface StepProps {
  draft: ConfigDraft;
  update: (fn: (d: ConfigDraft) => ConfigDraft) => void;
  errorsFor: (path: string) => string[] | undefined;
  warningsFor?: (path: string) => string[] | undefined;
}

// ---------------------------------------------------------------- 1. 品牌

function StepBrand({ draft, update, errorsFor }: StepProps) {
  const b = draft.brand;
  const setBrand = (patch: Partial<ConfigDraft['brand']>) =>
    update((d) => ({ ...d, brand: { ...d.brand, ...patch } }));

  return (
    <>
      <Field label="品牌名称" errors={errorsFor('brand.name')}>
        {/* Deliberately NOT "Auralis" — a placeholder identical to the demo
            value makes an empty field indistinguishable from a loaded one. */}
        <TextInput
          value={b.name}
          onChange={(v) => setBrand({ name: v })}
          placeholder="例：你的品牌名"
        />
      </Field>
      <Field
        label="官方域名（每行一个，至少一个）"
        errors={errorsFor('brand.official_domains')}
        hint="用于判定「官方来源被引用」——M1 的 official_cited 维度依赖它。"
      >
        <ListInput
          value={b.official_domains}
          onChange={(v) => setBrand({ official_domains: v })}
          placeholder={'auralis.com\nus.auralis.com'}
        />
      </Field>
      <Field
        label="品牌技术词（每行一个）"
        errors={errorsFor('brand.brand_tech_terms')}
        hint="自造技术名词。AI 是否复述这些词，是品牌心智是否被承接的直接证据。"
      >
        <ListInput
          value={b.brand_tech_terms}
          onChange={(v) => setBrand({ brand_tech_terms: v })}
          placeholder={'QuantumLite\nTrueGlare Pro'}
        />
      </Field>

      <Repeater
        title="产品 SKU"
        count={b.product_skus.length}
        onAdd={() => setBrand({ product_skus: [...b.product_skus, emptySku()] })}
      >
        {b.product_skus.map((s, i) => (
          <RepeaterItem
            key={i}
            label={s.sku || `SKU #${i + 1}`}
            onRemove={() =>
              setBrand({ product_skus: b.product_skus.filter((_, j) => j !== i) })
            }
          >
            <div className="row2">
              <Field label="SKU" errors={errorsFor(`brand.product_skus.${i}.sku`)}>
                <TextInput
                  value={s.sku}
                  onChange={(v) =>
                    setBrand({
                      product_skus: b.product_skus.map((x, j) =>
                        j === i ? { ...x, sku: v } : x,
                      ),
                    })
                  }
                />
              </Field>
              <Field label="层级 tier" errors={errorsFor(`brand.product_skus.${i}.tier`)}>
                <SelectInput
                  value={s.tier as (typeof BRAND_TIERS)[number]}
                  options={BRAND_TIERS}
                  onChange={(v) =>
                    setBrand({
                      product_skus: b.product_skus.map((x, j) =>
                        j === i ? { ...x, tier: v } : x,
                      ),
                    })
                  }
                />
              </Field>
            </div>
            <div className="row2">
              <Field label="价格" errors={errorsFor(`brand.product_skus.${i}.price`)}>
                <TextInput
                  type="number"
                  value={s.price}
                  onChange={(v) =>
                    setBrand({
                      product_skus: b.product_skus.map((x, j) =>
                        j === i ? { ...x, price: v } : x,
                      ),
                    })
                  }
                />
              </Field>
              <Field label="目标场景 target_scene">
                <TextInput
                  value={s.target_scene}
                  onChange={(v) =>
                    setBrand({
                      product_skus: b.product_skus.map((x, j) =>
                        j === i ? { ...x, target_scene: v } : x,
                      ),
                    })
                  }
                />
              </Field>
            </div>
            <Field label="核心卖点 core_usp">
              <TextInput
                value={s.core_usp}
                onChange={(v) =>
                  setBrand({
                    product_skus: b.product_skus.map((x, j) =>
                      j === i ? { ...x, core_usp: v } : x,
                    ),
                  })
                }
              />
            </Field>
          </RepeaterItem>
        ))}
      </Repeater>
    </>
  );
}

// ---------------------------------------------------------------- 2. 竞品

function StepCompetitors({ draft, update, errorsFor, warningsFor }: StepProps) {
  const list = draft.competitors;
  const setList = (competitors: ConfigDraft['competitors']) =>
    update((d) => ({ ...d, competitors }));

  return (
    <Repeater
      title="竞品"
      count={list.length}
      onAdd={() => setList([...list, emptyCompetitor()])}
      errors={errorsFor('competitors')}
      warnings={warningsFor?.('competitors')}
    >
      {list.map((c, i) => (
        <RepeaterItem
          key={i}
          label={c.name || `竞品 #${i + 1}`}
          onRemove={() => setList(list.filter((_, j) => j !== i))}
        >
          <div className="row2">
            <Field label="名称" errors={errorsFor(`competitors.${i}.name`)}>
              <TextInput
                value={c.name}
                onChange={(v) =>
                  setList(list.map((x, j) => (j === i ? { ...x, name: v } : x)))
                }
              />
            </Field>
            <Field label="层级 tier" errors={errorsFor(`competitors.${i}.tier`)}>
              <SelectInput
                value={c.tier as (typeof COMPETITOR_TIERS)[number] | ''}
                options={COMPETITOR_TIERS}
                placeholder="（不指定）"
                onChange={(v) =>
                  setList(list.map((x, j) => (j === i ? { ...x, tier: v } : x)))
                }
              />
            </Field>
          </div>
          <Field
            label="域名（每行一个，至少一个）"
            errors={errorsFor(`competitors.${i}.domains`)}
          >
            <ListInput
              value={c.domains}
              onChange={(v) =>
                setList(list.map((x, j) => (j === i ? { ...x, domains: v } : x)))
              }
            />
          </Field>
          <Field label="角色说明 role_note">
            <TextInput
              value={c.role_note}
              onChange={(v) =>
                setList(list.map((x, j) => (j === i ? { ...x, role_note: v } : x)))
              }
            />
          </Field>
        </RepeaterItem>
      ))}
    </Repeater>
  );
}

// ---------------------------------------------------------------- 3. 品类 & 市场

function StepCategory({ draft, update, errorsFor }: StepProps) {
  const c = draft.category;
  const setCat = (patch: Partial<ConfigDraft['category']>) =>
    update((d) => ({ ...d, category: { ...d.category, ...patch } }));

  return (
    <>
      <div className="row2">
        <Field label="品类名称" errors={errorsFor('category.name')}>
          <TextInput value={c.name} onChange={(v) => setCat({ name: v })} placeholder="TV" />
        </Field>
        <Field label="市场" errors={errorsFor('category.market')}>
          <TextInput value={c.market} onChange={(v) => setCat({ market: v })} placeholder="US" />
        </Field>
      </div>
      <Field label="货币" errors={errorsFor('category.currency')}>
        <TextInput value={c.currency} onChange={(v) => setCat({ currency: v })} />
      </Field>
      <Field label="价格带（每行一个）" errors={errorsFor('category.price_bands')}>
        <ListInput
          value={c.price_bands}
          onChange={(v) => setCat({ price_bands: v })}
          placeholder={'<$500\n$500-1000'}
        />
      </Field>
      <Field label="规格轴（每行一个）" errors={errorsFor('category.spec_axes')}>
        <ListInput value={c.spec_axes} onChange={(v) => setCat({ spec_axes: v })} />
      </Field>
      <Field
        label="权威信源（每行一个）"
        errors={errorsFor('category.category_special_rules.authority_sources')}
        hint="M4 用它区分「权威媒体引用」与「泛内容站引用」。"
      >
        <ListInput
          value={c.authority_sources}
          onChange={(v) => setCat({ authority_sources: v })}
          placeholder={'rtings.com\ncnet.com'}
        />
      </Field>
      <Field
        label="必含渠道（每行一个）"
        errors={errorsFor('category.category_special_rules.must_include_channels')}
      >
        <ListInput
          value={c.must_include_channels}
          onChange={(v) => setCat({ must_include_channels: v })}
          placeholder={'bestbuy.com\nwalmart.com'}
        />
      </Field>
    </>
  );
}

// ---------------------------------------------------------------- 4. 心智词表

function StepMindwords({ draft, update, errorsFor }: StepProps) {
  const list = draft.mindword_taxonomy;
  const setList = (mindword_taxonomy: ConfigDraft['mindword_taxonomy']) =>
    update((d) => ({ ...d, mindword_taxonomy }));

  return (
    <Repeater
      title="心智词表"
      count={list.length}
      onAdd={() => setList([...list, emptyMindword()])}
      errors={errorsFor('mindword_taxonomy')}
    >
      {list.map((m, i) => (
        <RepeaterItem
          key={i}
          label={m.name || `心智词 #${i + 1}`}
          onRemove={() => setList(list.filter((_, j) => j !== i))}
        >
          <Field label="名称" errors={errorsFor(`mindword_taxonomy.${i}.name`)}>
            <TextInput
              value={m.name}
              onChange={(v) =>
                setList(list.map((x, j) => (j === i ? { ...x, name: v } : x)))
              }
            />
          </Field>
          <div className="row2">
            <Field label="意图类型" errors={errorsFor(`mindword_taxonomy.${i}.intent_type`)}>
              <SelectInput
                value={m.intent_type as (typeof INTENT_TYPES)[number]}
                options={INTENT_TYPES}
                onChange={(v) =>
                  setList(list.map((x, j) => (j === i ? { ...x, intent_type: v } : x)))
                }
              />
            </Field>
            <Field label="漏斗层" errors={errorsFor(`mindword_taxonomy.${i}.funnel_layer`)}>
              <SelectInput
                value={m.funnel_layer as (typeof FUNNEL_LAYERS)[number]}
                options={FUNNEL_LAYERS}
                onChange={(v) =>
                  setList(list.map((x, j) => (j === i ? { ...x, funnel_layer: v } : x)))
                }
              />
            </Field>
          </div>
          <Field label="种子查询（每行一个）">
            <ListInput
              value={m.seed_queries}
              onChange={(v) =>
                setList(list.map((x, j) => (j === i ? { ...x, seed_queries: v } : x)))
              }
            />
          </Field>
        </RepeaterItem>
      ))}
    </Repeater>
  );
}

// ---------------------------------------------------------------- 5. 问题 & 关键词

function StepQuestions({
  draft,
  update,
  errorsFor,
  warningsFor,
  mindwordNames,
}: StepProps & { mindwordNames: string[] }) {
  const qs = draft.question_set;
  const kws = draft.keyword_set;
  const setQs = (question_set: ConfigDraft['question_set']) =>
    update((d) => ({ ...d, question_set }));
  const setKws = (keyword_set: ConfigDraft['keyword_set']) =>
    update((d) => ({ ...d, keyword_set }));

  return (
    <>
      <Repeater
        title="问题集"
        count={qs.length}
        onAdd={() => setQs([...qs, emptyQuestion(qs.length)])}
        errors={errorsFor('question_set')}
        warnings={warningsFor?.('question_set')}
      >
        {mindwordNames.length === 0 ? (
          <Note>
            心智词表为空。请先回到第 4 步录入心智词——问题的 mindword_class
            必须引用已存在的心智词，否则 M2 聚合会漏掉该问。
          </Note>
        ) : null}
        {qs.map((q, i) => (
          <RepeaterItem
            key={i}
            label={q.id || `问题 #${i + 1}`}
            onRemove={() => setQs(qs.filter((_, j) => j !== i))}
          >
            <div className="row2">
              <Field label="ID" errors={errorsFor(`question_set.${i}.id`)}>
                <TextInput
                  value={q.id}
                  onChange={(v) => setQs(qs.map((x, j) => (j === i ? { ...x, id: v } : x)))}
                />
              </Field>
              <Field label="漏斗层" errors={errorsFor(`question_set.${i}.funnel_layer`)}>
                <SelectInput
                  value={q.funnel_layer as (typeof FUNNEL_LAYERS)[number]}
                  options={FUNNEL_LAYERS}
                  onChange={(v) =>
                    setQs(qs.map((x, j) => (j === i ? { ...x, funnel_layer: v } : x)))
                  }
                />
              </Field>
            </div>
            <Field label="问题文本" errors={errorsFor(`question_set.${i}.text`)}>
              <TextInput
                value={q.text}
                onChange={(v) => setQs(qs.map((x, j) => (j === i ? { ...x, text: v } : x)))}
              />
            </Field>
            <Field
              label="心智词 mindword_class"
              errors={errorsFor(`question_set.${i}.mindword_class`)}
              hint="只能选第 4 步已录入的心智词。"
            >
              <SelectInput
                value={q.mindword_class}
                options={mindwordNames}
                placeholder="（不指定）"
                onChange={(v) =>
                  setQs(qs.map((x, j) => (j === i ? { ...x, mindword_class: v } : x)))
                }
              />
            </Field>
            <Field label="同台竞品（每行一个）">
              <ListInput
                value={q.same_stage_competitors}
                onChange={(v) =>
                  setQs(
                    qs.map((x, j) => (j === i ? { ...x, same_stage_competitors: v } : x)),
                  )
                }
                rows={2}
              />
            </Field>
          </RepeaterItem>
        ))}
      </Repeater>

      <Repeater
        title="关键词集"
        count={kws.length}
        onAdd={() => setKws([...kws, emptyKeyword()])}
        errors={errorsFor('keyword_set')}
        warnings={warningsFor?.('keyword_set')}
      >
        {kws.map((k, i) => (
          <RepeaterItem
            key={i}
            label={k.term || `关键词 #${i + 1}`}
            onRemove={() => setKws(kws.filter((_, j) => j !== i))}
          >
            <div className="row2">
              <Field label="关键词" errors={errorsFor(`keyword_set.${i}.term`)}>
                <TextInput
                  value={k.term}
                  onChange={(v) =>
                    setKws(kws.map((x, j) => (j === i ? { ...x, term: v } : x)))
                  }
                />
              </Field>
              <Field label="意图" errors={errorsFor(`keyword_set.${i}.intent`)}>
                <SelectInput
                  value={k.intent as (typeof KEYWORD_INTENTS)[number]}
                  options={KEYWORD_INTENTS}
                  onChange={(v) =>
                    setKws(kws.map((x, j) => (j === i ? { ...x, intent: v } : x)))
                  }
                />
              </Field>
            </div>
            <div className="row2">
              <Field
                label="月搜索量"
                errors={errorsFor(`keyword_set.${i}.monthly_volume`)}
                hint="留空表示未采集，不会被当作 0。"
              >
                <TextInput
                  type="number"
                  value={k.monthly_volume}
                  onChange={(v) =>
                    setKws(kws.map((x, j) => (j === i ? { ...x, monthly_volume: v } : x)))
                  }
                />
              </Field>
              <Field
                label="volume 置信度"
                errors={errorsFor(`keyword_set.${i}.volume_confidence`)}
              >
                <SelectInput
                  value={k.volume_confidence as (typeof VOLUME_CONFIDENCE)[number]}
                  options={VOLUME_CONFIDENCE}
                  onChange={(v) =>
                    setKws(
                      kws.map((x, j) => (j === i ? { ...x, volume_confidence: v } : x)),
                    )
                  }
                />
              </Field>
            </div>
            <Field label="对应卖点 mapped_usp">
              <TextInput
                value={k.mapped_usp}
                onChange={(v) =>
                  setKws(kws.map((x, j) => (j === i ? { ...x, mapped_usp: v } : x)))
                }
              />
            </Field>
          </RepeaterItem>
        ))}
      </Repeater>
    </>
  );
}

// ---------------------------------------------------------------- 6. 渠道 & 引擎 & 权重

function StepChannels({ draft, update, errorsFor }: StepProps) {
  const ch = draft.channels;
  const engines = draft.ai_engines;
  const w = draft.weights;

  const setCh = (patch: Partial<ConfigDraft['channels']>) =>
    update((d) => ({ ...d, channels: { ...d.channels, ...patch } }));
  const setEngines = (ai_engines: ConfigDraft['ai_engines']) =>
    update((d) => ({ ...d, ai_engines }));
  const setW = (patch: Partial<ConfigDraft['weights']>) =>
    update((d) => ({ ...d, weights: { ...d.weights, ...patch } }));

  const weightSum =
    Number(w.appearance || 0) +
    Number(w.rank || 0) +
    Number(w.sov || 0) +
    Number(w.official_cited || 0);

  return (
    <>
      <div className="row2">
        <Field label="电商渠道（每行一个）" errors={errorsFor('channels.ecom_marketplaces')}>
          <ListInput
            value={ch.ecom_marketplaces}
            onChange={(v) => setCh({ ecom_marketplaces: v })}
          />
        </Field>
        <Field label="社区（每行一个）" errors={errorsFor('channels.communities')}>
          <ListInput value={ch.communities} onChange={(v) => setCh({ communities: v })} />
        </Field>
      </div>
      <div className="row2">
        <Field label="视频平台（每行一个）" errors={errorsFor('channels.video_platforms')}>
          <ListInput
            value={ch.video_platforms}
            onChange={(v) => setCh({ video_platforms: v })}
          />
        </Field>
        <Field label="PR 信源（每行一个）" errors={errorsFor('channels.pr_sources')}>
          <ListInput value={ch.pr_sources} onChange={(v) => setCh({ pr_sources: v })} />
        </Field>
      </div>

      <Repeater
        title="AI 引擎"
        count={engines.length}
        onAdd={() => setEngines([...engines, emptyAiEngine()])}
        errors={errorsFor('ai_engines')}
      >
        {engines.map((e, i) => (
          <RepeaterItem
            key={i}
            label={e.name || `引擎 #${i + 1}`}
            onRemove={() => setEngines(engines.filter((_, j) => j !== i))}
          >
            <div className="row3">
              <Field label="名称" errors={errorsFor(`ai_engines.${i}.name`)}>
                <TextInput
                  value={e.name}
                  onChange={(v) =>
                    setEngines(engines.map((x, j) => (j === i ? { ...x, name: v } : x)))
                  }
                />
              </Field>
              <Field label="类型" errors={errorsFor(`ai_engines.${i}.type`)}>
                <SelectInput
                  value={e.type as (typeof ENGINE_TYPES)[number]}
                  options={ENGINE_TYPES}
                  onChange={(v) =>
                    setEngines(engines.map((x, j) => (j === i ? { ...x, type: v } : x)))
                  }
                />
              </Field>
              <Field label="采集方式" errors={errorsFor(`ai_engines.${i}.collector`)}>
                <SelectInput
                  value={e.collector as (typeof COLLECTORS)[number]}
                  options={COLLECTORS}
                  onChange={(v) =>
                    setEngines(engines.map((x, j) => (j === i ? { ...x, collector: v } : x)))
                  }
                />
              </Field>
            </div>
          </RepeaterItem>
        ))}
      </Repeater>

      <h3 style={{ fontSize: 13, margin: '0 0 8px' }}>
        GEO Score 权重
        <span style={{ color: weightSum === 100 ? 'var(--green)' : 'var(--amber)' }}>
          {' '}
          · 合计 {weightSum}
        </span>
      </h3>
      <Note>默认 40/25/20/15。合计不等于 100 不会阻止提交，但分数不再是百分制口径。</Note>
      <div className="row2" style={{ marginTop: 8 }}>
        <Field label="出现率 appearance" errors={errorsFor('weights.geo_score.appearance')}>
          <TextInput
            type="number"
            value={w.appearance}
            onChange={(v) => setW({ appearance: v })}
          />
        </Field>
        <Field label="排名 rank" errors={errorsFor('weights.geo_score.rank')}>
          <TextInput type="number" value={w.rank} onChange={(v) => setW({ rank: v })} />
        </Field>
      </div>
      <div className="row2">
        <Field label="声量 sov" errors={errorsFor('weights.geo_score.sov')}>
          <TextInput type="number" value={w.sov} onChange={(v) => setW({ sov: v })} />
        </Field>
        <Field
          label="官方被引 official_cited"
          errors={errorsFor('weights.geo_score.official_cited')}
        >
          <TextInput
            type="number"
            value={w.official_cited}
            onChange={(v) => setW({ official_cited: v })}
          />
        </Field>
      </div>

      <Field
        label="域名黑名单（每行一个）"
        errors={errorsFor('domain_blacklist')}
        hint="命中的引用会在 M4 信源结构中被剔除。"
      >
        <ListInput
          value={draft.domain_blacklist}
          onChange={(v) => update((d) => ({ ...d, domain_blacklist: v }))}
        />
      </Field>
    </>
  );
}
