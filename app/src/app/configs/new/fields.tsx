'use client';

import type { ReactNode } from 'react';

/**
 * Form primitives for the config wizard. Presentational only — every one of
 * them takes its value and onChange from the wizard's single draft state, so
 * the assembled object stays the one source of truth that validateConfig sees.
 */

export interface FieldProps {
  label: string;
  /** Validation messages resolved for this field's schema path. */
  errors?: string[];
  warnings?: string[];
  hint?: string;
  children: ReactNode;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: '1px solid var(--line)',
  borderRadius: 8,
  padding: '6px 9px',
  fontSize: 13,
  fontFamily: 'inherit',
  color: 'var(--ink)',
  background: '#fff',
};

export function Field({ label, errors, warnings, hint, children }: FieldProps) {
  const invalid = (errors?.length ?? 0) > 0;
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <div
        style={{
          fontSize: 11.5,
          fontWeight: 600,
          color: 'var(--sub)',
          marginBottom: 4,
        }}
      >
        {label}
      </div>
      <div
        style={
          invalid
            ? { outline: '1px solid var(--red)', borderRadius: 8 }
            : undefined
        }
      >
        {children}
      </div>
      {hint ? <div className="note">{hint}</div> : null}
      {errors?.map((m) => (
        <div
          key={m}
          role="alert"
          style={{ fontSize: 11.5, color: 'var(--red)', marginTop: 4 }}
        >
          {m}
        </div>
      ))}
      {warnings?.map((m) => (
        <div key={m} style={{ fontSize: 11.5, color: 'var(--amber)', marginTop: 4 }}>
          {m}
        </div>
      ))}
    </label>
  );
}

export interface TextInputProps {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: 'text' | 'number';
}

export function TextInput({ value, onChange, placeholder, type = 'text' }: TextInputProps) {
  return (
    <input
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      style={inputStyle}
    />
  );
}

export interface SelectInputProps<T extends string> {
  value: T | '';
  options: readonly T[];
  onChange: (v: T) => void;
  /** Shown as the first, unselectable option when the value is empty. */
  placeholder?: string;
  labelOf?: (v: T) => string;
}

export function SelectInput<T extends string>({
  value,
  options,
  onChange,
  placeholder,
  labelOf,
}: SelectInputProps<T>) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      style={inputStyle}
    >
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o} value={o}>
          {labelOf ? labelOf(o) : o}
        </option>
      ))}
    </select>
  );
}

export interface ListInputProps {
  /** Newline/comma-free semantics: one entry per line keeps commas usable in values. */
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  rows?: number;
}

/** Multi-value editor. One entry per line — values may contain commas. */
export function ListInput({ value, onChange, placeholder, rows = 3 }: ListInputProps) {
  return (
    <textarea
      value={value.join('\n')}
      placeholder={placeholder}
      rows={rows}
      onChange={(e) =>
        onChange(
          e.target.value
            .split('\n')
            .map((s) => s.trim())
            .filter((s) => s.length > 0),
        )
      }
      style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.5 }}
    />
  );
}

export interface RepeaterProps {
  title: string;
  count: number;
  onAdd: () => void;
  addLabel?: string;
  errors?: string[];
  warnings?: string[];
  children: ReactNode;
}

/** Wrapper for an array-of-objects section with an add button. */
export function Repeater({
  title,
  count,
  onAdd,
  addLabel = '+ 添加',
  errors,
  warnings,
  children,
}: RepeaterProps) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          marginBottom: 8,
        }}
      >
        <h3 style={{ fontSize: 13, margin: 0 }}>
          {title}
          <span style={{ color: 'var(--muted)', fontWeight: 400 }}> · {count}</span>
        </h3>
        <button type="button" onClick={onAdd} style={buttonStyle('ghost')}>
          {addLabel}
        </button>
      </div>
      {errors?.map((m) => (
        <div key={m} role="alert" style={{ fontSize: 11.5, color: 'var(--red)' }}>
          {m}
        </div>
      ))}
      {warnings?.map((m) => (
        <div key={m} style={{ fontSize: 11.5, color: 'var(--amber)' }}>
          {m}
        </div>
      ))}
      {children}
    </div>
  );
}

export interface RepeaterItemProps {
  label: string;
  onRemove: () => void;
  children: ReactNode;
}

export function RepeaterItem({ label, onRemove, children }: RepeaterItemProps) {
  return (
    <div
      style={{
        border: '1px solid var(--line)',
        borderRadius: 11,
        padding: '12px 14px',
        marginBottom: 10,
        background: 'var(--card-soft)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8,
        }}
      >
        <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sub)' }}>
          {label}
        </span>
        <button type="button" onClick={onRemove} style={buttonStyle('danger')}>
          删除
        </button>
      </div>
      {children}
    </div>
  );
}

export type ButtonTone = 'primary' | 'ghost' | 'danger';

export function buttonStyle(tone: ButtonTone): React.CSSProperties {
  const base: React.CSSProperties = {
    fontSize: 12,
    fontWeight: 600,
    fontFamily: 'inherit',
    borderRadius: 8,
    padding: '5px 12px',
    cursor: 'pointer',
    border: '1px solid var(--line)',
    background: '#fff',
    color: 'var(--ink)',
  };
  if (tone === 'primary') {
    return { ...base, background: 'var(--blue)', borderColor: 'var(--blue)', color: '#fff' };
  }
  if (tone === 'danger') {
    return { ...base, color: 'var(--red)', borderColor: '#f0d4da' };
  }
  return base;
}
