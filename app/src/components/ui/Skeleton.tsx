/**
 * Heights mirror `.chartbox` (250px) and `.chartbox.sm` (210px) so swapping a
 * skeleton for the real chart causes zero layout shift (CLS).
 */
export type SkeletonVariant = 'chart' | 'chart-sm' | 'text' | 'block';

const VARIANT_HEIGHT: Record<SkeletonVariant, number> = {
  chart: 250,
  'chart-sm': 210,
  text: 14,
  block: 60,
};

export interface SkeletonProps {
  variant?: SkeletonVariant;
  /** Explicit height override in px. */
  height?: number;
  width?: string;
  /** Repeat count — useful for text lines. */
  lines?: number;
}

export function Skeleton({
  variant = 'block',
  height,
  width = '100%',
  lines = 1,
}: SkeletonProps) {
  const h = height ?? VARIANT_HEIGHT[variant];
  return (
    <div aria-hidden="true" style={{ display: 'grid', gap: 8, marginTop: 6 }}>
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          style={{
            height: h,
            width,
            borderRadius: variant === 'text' ? 4 : 11,
            background:
              'linear-gradient(90deg,#eef2f8 0%,#f6f8fc 50%,#eef2f8 100%)',
            backgroundSize: '200% 100%',
          }}
        />
      ))}
    </div>
  );
}

export default Skeleton;
