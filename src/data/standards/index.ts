import type { CodeStandard } from '../../types/electrical';
import type { Citation, RuleId, StandardPack, VerificationStatus } from './types';
import { PEC_PACK } from './pec';
import { IEC_PACK } from './iec';

export * from './types';
export { SOURCES, SOURCES_CHECKED } from './sources';

/** One pack per CodeStandard: the compiler asks for a pack when a code is added to that type. */
export const STANDARDS: Record<CodeStandard, StandardPack> = { PEC: PEC_PACK, IEC: IEC_PACK };

export const STATUS_LABEL: Record<VerificationStatus, string> = {
  official: 'Official preview',
  secondary: 'Secondary source',
  unverified: 'Unverified',
  advice: 'Engineering advice',
};

/** The reference text shown on a finding and in reports. A clause no public source confirms says so. */
export function citeLabel(pack: StandardPack, cite: Citation): string {
  if (cite.clauseStatus === 'advice') return 'Engineering advice';
  if (!cite.clause) return `${pack.name} (clause to be verified)`;
  return cite.clauseStatus === 'unverified' ? `${cite.clause} (clause to be verified)` : cite.clause;
}

export type ReferenceSectionId = 'wires' | 'protection' | 'colours' | 'voltage' | 'conduit' | 'rules' | 'confirm' | 'sources';

/** Where to open the References panel */
export interface ReferenceTarget {
  section?: ReferenceSectionId;
  /** Opens the rules section at this rule */
  ruleId?: RuleId;
}

export interface ChecklistItem {
  key: string;
  title: string;
  /** What the app currently applies */
  detail: string;
  cite: Citation;
}

/**
 * Everything in a pack that should be confirmed against the official book: all items except engineering advice
 * and those already read in an official preview. Unverified ones come first.
 */
export function checklist(pack: StandardPack): ChecklistItem[] {
  const items: ChecklistItem[] = [
    { key: 'ampacity', title: 'Conductor ampacities', detail: `${pack.ampacity.basis}: ${pack.wires.map((w) => `${w.name} ${w.ampacityCopper75C} A`).join(', ')}.`, cite: pack.ampacity },
    { key: 'breaker-limit', title: 'Largest breaker for each conductor', detail: pack.wires.map((w) => `${w.name} ${w.maxBreakerAmps} A`).join(', ') + '.', cite: pack.breakerLimit },
    { key: 'breaker-sizes', title: 'Standard breaker ratings', detail: `${pack.breakerSizes.join(', ')} A.`, cite: pack.breakerSizesCite },
    ...pack.colors.map((c) => ({ key: `colour-${c.role}`, title: `Colour: ${c.role}`, detail: `${c.colour}.`, cite: c.cite })),
    { key: 'cable-k', title: 'Cable withstand constant k', detail: `k = ${pack.cableK.value} for PVC-insulated copper.`, cite: pack.cableK.cite },
    ...(Object.keys(pack.rules) as RuleId[]).map((id) => ({ key: `rule-${id}`, title: pack.rules[id].title, detail: pack.rules[id].requirement, cite: pack.rules[id].cite })),
  ];
  const done = (c: Citation) => c.status === 'advice' || (c.status === 'official' && c.clauseStatus === 'official');
  const rank = (c: Citation) => (c.status === 'unverified' || c.clauseStatus === 'unverified' ? 0 : 1);
  return items.filter((i) => !done(i.cite)).sort((a, b) => rank(a.cite) - rank(b.cite));
}
