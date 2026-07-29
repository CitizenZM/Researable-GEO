import { COLORS } from '@/lib/tokens';

export interface FunnelStage {
  label: string;
  value: number;
  /** Bar fill; defaults to the neutral slate ramp. */
  color?: string;
  /** Override the right-hand readout (defaults to a localized number). */
  display?: string;
}

export interface FunnelBarsProps {
  stages: FunnelStage[];
  /** Denominator for bar width. Defaults to the largest stage value. */
  max?: number;
}

export function FunnelBars({ stages, max }: FunnelBarsProps) {
  const denom = max ?? Math.max(...stages.map((s) => s.value), 1);

  return (
    <div className="bars">
      {stages.map((s) => {
        const pct = denom > 0 ? (s.value / denom) * 100 : 0;
        return (
          <div className="r" key={s.label}>
            <div>{s.label}</div>
            <div className="track">
              <div
                className="fill"
                style={{
                  width: `${pct.toFixed(1)}%`,
                  background: s.color ?? COLORS.slateMid,
                }}
              />
            </div>
            <div style={{ textAlign: 'right' }}>
              {s.display ?? s.value.toLocaleString()}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default FunnelBars;
