/**
 * What the References panel shows, built from a standard pack. A new pack needs nothing here.
 */
import { SOURCES, type SourceId } from './sources';
import { checklist, citeLabel, type ReferenceSectionId } from './index';
import type { Citation, RuleId, StandardPack } from './types';

export const REFERENCE_SECTIONS: { id: ReferenceSectionId; title: string; short: string }[] = [
  { id: 'wires', title: 'Wire sizes and ampacity', short: 'Wires' },
  { id: 'protection', title: 'Breakers and protection', short: 'Protection' },
  { id: 'colours', title: 'Conductor colours', short: 'Colours' },
  { id: 'voltage', title: 'Voltage drop', short: 'Voltage drop' },
  { id: 'conduit', title: 'Conduit fill', short: 'Conduit' },
  { id: 'rules', title: 'Code Inspector rules', short: 'Rules' },
  { id: 'confirm', title: 'To confirm', short: 'To confirm' },
  { id: 'sources', title: 'Sources', short: 'Sources' },
];

export interface ReferenceEntry {
  key: string;
  section: ReferenceSectionId;
  title: string;
  /** Rules only */
  tag?: 'Mandatory' | 'Advisory';
  text?: string;
  /** First row is the header */
  table?: string[][];
  /** How the Code Inspector applies it */
  applied?: string;
  cite: Citation;
}

export function referenceEntries(pack: StandardPack): ReferenceEntry[] {
  const rules = (Object.keys(pack.rules) as RuleId[]).map((id): ReferenceEntry => {
    const rule = pack.rules[id];
    return { key: `rule-${id}`, section: 'rules', title: rule.title, tag: rule.severity === 'error' ? 'Mandatory' : 'Advisory', text: rule.requirement, applied: rule.applied, cite: rule.cite };
  });
  const conduit: ReferenceEntry = pack.conduitFill
    ? {
        key: 'conduit-fill',
        section: 'conduit',
        title: 'Largest conductor fill of a raceway',
        text: 'WireWise estimates the fill from the number of wires in the project, so the Code Inspector reports it as advice.',
        table: [['Conductors', 'Largest fill'], ...pack.conduitFill.rows.map((r) => [r.conductors, `${r.percent}%`])],
        cite: pack.conduitFill.cite,
      }
    : { key: 'conduit-fill', section: 'conduit', title: 'No confirmed fill limit', text: pack.rules.conduit_fill.requirement, applied: pack.rules.conduit_fill.cite.note, cite: pack.rules.conduit_fill.cite };

  return [
    {
      key: 'ampacity',
      section: 'wires',
      title: 'Copper conductors',
      text: pack.ampacity.basis,
      table: [['Size', 'Area (mm²)', 'Ampacity (A)', 'Largest breaker (A)'], ...pack.wires.map((w) => [w.name, String(w.crossSectionMm2), String(w.ampacityCopper75C), String(w.maxBreakerAmps)])],
      cite: pack.ampacity,
    },
    { key: 'breaker-limit', section: 'protection', title: 'Largest breaker for each conductor', text: pack.breakerLimit.basis, cite: pack.breakerLimit },
    { key: 'breaker-sizes', section: 'protection', title: 'Standard breaker ratings', text: `${pack.breakerSizes.join(', ')} A`, cite: pack.breakerSizesCite },
    { key: 'cable-k', section: 'protection', title: 'Cable withstand constant', text: `k = ${pack.cableK.value} for PVC-insulated copper, used for the cable line t = (k × S / I)² on the curve plot.`, cite: pack.cableK.cite },
    ...pack.colors.map((c, i): ReferenceEntry => ({ key: `colour-${i}`, section: 'colours', title: c.role, text: c.colour, cite: c.cite })),
    { key: 'voltage-drop', section: 'voltage', title: 'Advised limits', text: pack.voltageDrop.summary, applied: pack.rules.voltage_drop.applied, cite: pack.voltageDrop.cite },
    conduit,
    ...rules.filter((r) => r.tag === 'Mandatory'),
    ...rules.filter((r) => r.tag === 'Advisory'),
    ...checklist(pack).map((item): ReferenceEntry => ({ key: `confirm-${item.key}`, section: 'confirm', title: item.title, text: item.detail, cite: item.cite })),
  ];
}

/** Entries matching every word of the query. The "To confirm" list repeats other entries, so it is left out. */
export function searchReference(pack: StandardPack, query: string, entries: ReferenceEntry[] = referenceEntries(pack)): ReferenceEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return entries.filter((e) => {
    if (e.section === 'confirm') return false;
    const section = REFERENCE_SECTIONS.find((s) => s.id === e.section)!.title;
    const haystack = [section, e.title, e.tag, e.text, e.applied, citeLabel(pack, e.cite), ...(e.table ?? []).flat()].join(' ').toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

/** Every source a pack cites, in the order the entries use them */
export function packSources(pack: StandardPack): SourceId[] {
  const cites: Citation[] = [pack.edition, ...referenceEntries(pack).map((e) => e.cite)];
  const seen = new Set<string>(cites.flatMap((c) => c.sources));
  return [...seen].filter((id): id is SourceId => id in SOURCES);
}
