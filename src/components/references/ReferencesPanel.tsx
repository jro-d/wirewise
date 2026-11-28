import React, { useEffect, useRef, useState } from 'react';
import { BookMarked, ExternalLink, Search, X } from 'lucide-react';
import type { CodeStandard } from '../../types/electrical';
import type { Breakpoint } from '../../hooks/useBreakpoint';
import { STANDARDS, SOURCES, SOURCES_CHECKED, STATUS_LABEL, citeLabel, type Citation, type ReferenceSectionId, type ReferenceTarget, type StandardPack, type VerificationStatus } from '../../data/standards';
import { REFERENCE_SECTIONS, ReferenceEntry, packSources, referenceEntries, searchReference } from '../../data/standards/reference';
import { Kbd } from '../help/KeyText';
import { ModalShell } from '../help/ModalShell';

interface ReferencesPanelProps {
  layout: Breakpoint;
  /** The project's standard; the panel can switch without changing the project */
  standard: CodeStandard;
  target?: ReferenceTarget;
  onClose: () => void;
}

const BUTTON =
  'inline-flex items-center justify-center gap-1.5 rounded-md border text-[13px] font-medium transition motion-reduce:transition-none focus-visible:outline-none focus-visible:shadow-focus';
const SECONDARY = `${BUTTON} border-border-strong bg-surface text-ink hover:bg-surface-hover`;
const EYEBROW = 'font-display font-semibold uppercase tracking-[0.08em] text-xs text-ink-muted';
const BADGE = 'rounded-sm px-1.5 py-px text-[11px] font-medium whitespace-nowrap';
const ICON_BUTTON = 'inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-hover shrink-0 focus-visible:outline-none focus-visible:shadow-focus';

const STATUS_TONE: Record<VerificationStatus, string> = {
  official: 'bg-ok-soft text-ok',
  secondary: 'bg-probe-soft text-probe',
  unverified: 'bg-warning-soft text-warning',
  advice: 'bg-surface-sunken text-ink-muted',
};

// The desktop app opens plain links in the system browser; a new-tab target would be swallowed there
const external = () => (window.wirewiseDesktop ? {} : { target: '_blank', rel: 'noopener noreferrer' });

const SourceLink: React.FC<{ id: string; full?: boolean }> = ({ id, full }) => {
  const source = SOURCES[id as keyof typeof SOURCES];
  if (!source) return null;
  return (
    <a href={source.url} {...external()} title={source.title} className="inline-flex items-start gap-1 rounded-sm text-probe underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:shadow-focus">
      <span>{full ? source.title : source.publisher}</span>
      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
    </a>
  );
};

const CiteLine: React.FC<{ pack: StandardPack; cite: Citation }> = ({ pack, cite }) => (
  <div className="flex flex-col gap-1.5 border-t border-border pt-2 text-xs text-ink-muted">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-mono font-medium text-ink">{citeLabel(pack, cite)}</span>
      <span className={`${BADGE} ${STATUS_TONE[cite.status]}`}>{STATUS_LABEL[cite.status]}</span>
      {cite.clause && cite.clauseStatus !== cite.status && (
        <span className={`${BADGE} ${STATUS_TONE[cite.clauseStatus]}`}>Clause number: {STATUS_LABEL[cite.clauseStatus].toLowerCase()}</span>
      )}
    </div>
    {cite.note && <p className="m-0 leading-normal">{cite.note}</p>}
    {cite.sources.length > 0 && (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>Source:</span>
        {cite.sources.map((id) => (
          <SourceLink key={id} id={id} />
        ))}
      </div>
    )}
  </div>
);

const EntryCard: React.FC<{ pack: StandardPack; entry: ReferenceEntry; highlighted: boolean }> = ({ pack, entry, highlighted }) => (
  <article id={`ref-${entry.key}`} aria-current={highlighted || undefined} className={`flex flex-col gap-2 rounded-lg border p-3 ${highlighted ? 'border-probe shadow-focus' : 'border-border'}`}>
    <div className="flex items-start gap-2">
      <h4 className="m-0 flex-1 text-[13px] font-semibold">{entry.title}</h4>
      {entry.tag && <span className={`${BADGE} ${entry.tag === 'Mandatory' ? 'bg-danger-soft text-danger' : 'bg-surface-sunken text-ink-muted'}`}>{entry.tag}</span>}
    </div>
    {entry.text && <p className="m-0 text-[13px] leading-relaxed text-ink-muted">{entry.text}</p>}
    {entry.table && (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr>
              {entry.table[0].map((head) => (
                <th key={head} scope="col" className="border-b border-border-strong py-1.5 pr-3 font-semibold">{head}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entry.table.slice(1).map((row) => (
              <tr key={row[0]}>
                {row.map((cell, i) => (
                  <td key={i} className={`border-b border-border py-1.5 pr-3 font-mono ${i === 0 ? 'whitespace-nowrap font-medium' : ''}`}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {entry.applied && (
      <p className="m-0 text-xs leading-normal">
        <strong>In WireWise:</strong> {entry.applied}
      </p>
    )}
    <CiteLine pack={pack} cite={entry.cite} />
  </article>
);

/**
 * Help > Code References: what the app applies for each standard, with its source and how far it is confirmed.
 * Desktop: large dialog with a section sidebar. Tablet: right drawer with section chips. Phone: full sheet.
 */
export const ReferencesPanel: React.FC<ReferencesPanelProps> = ({ layout, standard, target, onClose }) => {
  const [selected, setSelected] = useState<CodeStandard>(standard);
  const [section, setSection] = useState<ReferenceSectionId>(target?.ruleId ? 'rules' : target?.section ?? 'wires');
  const [highlight, setHighlight] = useState(target?.ruleId ? `rule-${target.ruleId}` : null);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const desktop = layout === 'desktop';
  const phone = layout === 'phone';
  const pack = STANDARDS[selected];
  const entries = referenceEntries(pack);
  const q = query.trim();
  const current = REFERENCE_SECTIONS.find((s) => s.id === section)!;
  const control = desktop ? 'h-8' : 'h-11';

  // Opened from a finding: bring its rule into view
  useEffect(() => {
    if (!highlight) return;
    const frame = window.requestAnimationFrame(() => bodyRef.current?.querySelector(`#ref-${highlight}`)?.scrollIntoView({ block: 'center' }));
    return () => window.cancelAnimationFrame(frame);
  }, [highlight, selected]);

  const goTo = (id: ReferenceSectionId) => {
    setQuery('');
    setHighlight(null);
    setSection(id);
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === '/' && (e.target as HTMLElement).tagName !== 'INPUT') {
      e.preventDefault();
      searchRef.current?.focus();
    }
  };

  const standardSwitch = (
    <div role="group" aria-label="Standard" className="flex shrink-0 gap-0.5 rounded-md border border-border-strong bg-surface-sunken p-0.5">
      {Object.values(STANDARDS).map((s) => (
        <button
          key={s.id}
          type="button"
          aria-pressed={s.id === selected}
          onClick={() => setSelected(s.id)}
          className={`rounded-sm px-3 text-[13px] focus-visible:outline-none focus-visible:shadow-focus ${desktop ? 'h-7' : 'h-10'} ${s.id === selected ? 'bg-surface font-semibold text-ink shadow-1' : 'font-medium text-ink-muted hover:text-ink'}`}
        >
          {s.id}
        </button>
      ))}
    </div>
  );

  const search = (className: string) => (
    <label className={`flex items-center gap-1.5 rounded-md border border-border-strong bg-surface px-2 text-[13px] text-ink-muted focus-within:border-probe focus-within:shadow-focus ${className}`}>
      <Search className="h-4 w-4 shrink-0" />
      <input
        ref={searchRef}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search references"
        aria-label="Search references"
        className="min-w-0 flex-1 bg-transparent text-ink placeholder:text-ink-muted focus:outline-none focus-visible:shadow-none [&::-webkit-search-cancel-button]:appearance-none"
      />
      {desktop && <Kbd>/</Kbd>}
    </label>
  );

  const card = (entry: ReferenceEntry) => <EntryCard key={entry.key} pack={pack} entry={entry} highlighted={entry.key === highlight} />;

  let content: React.ReactNode;
  if (q) {
    const found = searchReference(pack, q, entries);
    content = found.length ? (
      REFERENCE_SECTIONS.filter((s) => found.some((e) => e.section === s.id)).map((s) => (
        <section key={s.id} className="flex flex-col gap-2">
          <button type="button" onClick={() => goTo(s.id)} className={`${EYEBROW} self-start rounded-sm hover:underline focus-visible:outline-none focus-visible:shadow-focus`}>
            {s.title}
          </button>
          {found.filter((e) => e.section === s.id).map(card)}
        </section>
      ))
    ) : (
      <div className="flex flex-col gap-2" role="status">
        <div className="text-[13px] font-semibold">
          Nothing in {pack.name} matches "{q}"
        </div>
        <div className="text-xs text-ink-muted">Try a shorter word, or switch the standard.</div>
        <button type="button" onClick={() => setQuery('')} className={`${SECONDARY} ${control} self-start px-3`}>
          Clear search
        </button>
      </div>
    );
  } else {
    content = (
      <>
        <h3 className={`m-0 font-semibold leading-tight ${desktop ? 'text-xl' : 'text-base'}`}>{current.title}</h3>
        <div className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-xs leading-relaxed">
          <strong className="text-warning">Training aid.</strong> {pack.longName}, summarised in WireWise's own words. Confirm every value in the official code before real work.
          {section === 'wires' && <> {pack.edition.text}</>}
        </div>
        {section === 'confirm' && (
          <p className="m-0 text-[13px] leading-relaxed text-ink-muted">
            Check these against your official copy. Unverified items come first; the others rest on a public page that is not the standard itself.
          </p>
        )}
        {section === 'sources' ? (
          <>
            <p className="m-0 text-[13px] leading-relaxed text-ink-muted">
              Public pages used for {pack.name}, checked on {SOURCES_CHECKED}. Only the publisher previews come from a standards body, and none is the full code.
            </p>
            <ul className="m-0 flex list-none flex-col p-0 text-[13px]">
              {packSources(pack).map((id) => (
                <li key={id} className="flex flex-col gap-0.5 border-t border-border py-2">
                  <span>
                    <SourceLink id={id} full />
                  </span>
                  <span className="text-xs text-ink-muted">{SOURCES[id].publisher}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          entries.filter((e) => e.section === section).map(card)
        )}
      </>
    );
  }

  const closeButton = (
    <button type="button" onClick={onClose} aria-label="Close references" className={`${ICON_BUTTON} ${desktop ? 'h-8 w-8' : 'h-11 w-11'}`}>
      <X className="h-4 w-4" />
    </button>
  );
  const title = (className: string) => (
    <h2 data-autofocus tabIndex={-1} className={`m-0 flex-1 font-semibold focus:outline-none focus-visible:shadow-none ${className}`}>
      Code References
    </h2>
  );
  const body = (
    <div ref={bodyRef} key={q ? `search-${selected}` : `${section}-${selected}`} className={`flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto select-text [&>*]:shrink-0 ${desktop ? 'p-6' : 'p-3'}`}>
      {content}
    </div>
  );

  return (
    <ModalShell
      label="Code References"
      onDismiss={onClose}
      onKeyDown={handleKey}
      placement={desktop ? 'center' : phone ? 'full' : 'right'}
      panelClassName={
        desktop
          ? 'w-[960px] max-w-full h-[680px] max-h-full rounded-lg border border-border'
          : phone
          ? 'w-full h-full'
          : 'w-[560px] max-w-full h-full rounded-l-lg border-l border-border'
      }
    >
      {desktop ? (
        <>
          <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
            <BookMarked className="h-4 w-4 shrink-0 text-ink-muted" />
            {title('text-base')}
            {standardSwitch}
            {search('h-8 w-[260px]')}
            {closeButton}
          </header>
          <div className="flex min-h-0 flex-1">
            <nav aria-label="Reference sections" className="flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border bg-surface-sunken p-3">
              <div className={`${EYEBROW} px-2.5 pb-2 pt-1`}>{pack.name}</div>
              {REFERENCE_SECTIONS.map((s) => {
                const active = !q && s.id === section;
                const count = s.id === 'confirm' ? entries.filter((e) => e.section === 'confirm').length : 0;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => goTo(s.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex h-9 w-full shrink-0 items-center gap-2 rounded-md px-2.5 text-left text-[13px] focus-visible:outline-none focus-visible:shadow-focus ${
                      active ? 'bg-probe-soft font-semibold text-probe' : 'font-medium text-ink hover:bg-surface-hover'
                    }`}
                  >
                    <span className="flex-1">{s.title}</span>
                    {count > 0 && <span className="font-mono text-[11px] opacity-80">{count}</span>}
                  </button>
                );
              })}
            </nav>
            {body}
          </div>
          <footer className="flex h-12 shrink-0 items-center gap-3 border-t border-border bg-surface-sunken px-4">
            <span className="flex-1 font-mono text-[11px] text-ink-muted">Sources checked {SOURCES_CHECKED}</span>
            <span className="text-xs text-ink-muted">
              <Kbd>Esc</Kbd> closes
            </span>
            <button type="button" onClick={onClose} className={`${SECONDARY} h-8 px-3`}>
              Close
            </button>
          </footer>
        </>
      ) : (
        <>
          <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-border pl-3 pr-1">
            {title('text-sm')}
            {closeButton}
          </header>
          <div className="flex shrink-0 gap-2 px-3 py-2">
            {standardSwitch}
            {search('h-11 min-w-0 flex-1')}
          </div>
          <nav aria-label="Reference sections" className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-border px-3 pb-2">
            {REFERENCE_SECTIONS.map((s) => {
              const active = !q && s.id === section;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goTo(s.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`${BUTTON} h-11 shrink-0 px-3 ${active ? 'border-probe bg-probe-soft font-semibold text-probe' : 'border-border-strong bg-surface text-ink'}`}
                >
                  {s.short}
                </button>
              );
            })}
          </nav>
          {body}
        </>
      )}
    </ModalShell>
  );
};
