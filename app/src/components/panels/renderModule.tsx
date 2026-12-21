import type { ReactNode } from 'react';
import type { ModuleResult } from '@/lib/modules/base';
import type { VisibilityConfig } from '@/lib/config/schema';
import {
  M1Panel,
  M2Panel,
  M3Panel,
  M4Panel,
  M5Panel,
  M6Panel,
  M7Panel,
  M8Panel,
  M9Panel,
  M10Panel,
  M11Panel,
  M12Panel,
  M13Panel,
} from './index';

/**
 * Module id → panel element.
 *
 * The routes are driven by `PAGES[…].tabs[].modules`, which is a list of module
 * ids. Something has to turn an id into a component, and doing it once here
 * keeps the six route files free of a per-module switch each. Panels that need
 * more than `module` (M6's threshold, M8's own-brand name) read it from the
 * config passed through, so the call site stays uniform.
 */
export function renderModulePanel(
  moduleId: string,
  modules: Map<string, ModuleResult>,
  config: VisibilityConfig,
): ReactNode {
  const result = modules.get(moduleId);

  switch (moduleId) {
    case 'm1':
      return <M1Panel key="m1" module={result} />;
    case 'm2':
      return <M2Panel key="m2" module={result} />;
    case 'm3':
      return <M3Panel key="m3" module={result} />;
    case 'm4':
      return <M4Panel key="m4" module={result} />;
    case 'm5':
      return <M5Panel key="m5" module={result} />;
    case 'm6':
      // Threshold comes from config so the panel's caveat matches the one the
      // IntegrityValidator applied to M6's own finding text.
      return (
        <M6Panel
          key="m6"
          module={result}
          causationThreshold={config.integrity_rules.causation_r_threshold}
        />
      );
    case 'm7':
      return <M7Panel key="m7" module={result} />;
    case 'm8':
      return <M8Panel key="m8" module={result} brandName={config.brand.name} />;
    case 'm9':
      return <M9Panel key="m9" module={result} />;
    case 'm10':
      return <M10Panel key="m10" module={result} />;
    case 'm11':
      return <M11Panel key="m11" module={result} />;
    case 'm12':
      return <M12Panel key="m12" module={result} />;
    case 'm13':
      return <M13Panel key="m13" module={result} />;
    default:
      return null;
  }
}
