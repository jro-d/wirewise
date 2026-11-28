/**
 * Release notes shown by "What's New" and Help > Update Logs. Bundled with the app so they work offline.
 * Newest first. The top entry must match the version in package.json (a test checks this).
 * Keep at most five bullets per category: a bold lead, then one sentence.
 */
export type ChangeKind = 'new' | 'improved' | 'fixed';

export const CHANGE_KINDS: ChangeKind[] = ['new', 'improved', 'fixed'];

export const CHANGE_KIND_LABEL: Record<ChangeKind, string> = { new: 'New', improved: 'Improved', fixed: 'Fixed' };

export const MAX_BULLETS_PER_KIND = 5;

export interface ChangeBullet {
  lead: string;
  text: string;
}

export interface Release {
  version: string;
  /** ISO date (YYYY-MM-DD). null until the release is tagged. */
  date: string | null;
  /** One line shown while the release is collapsed */
  summary: string;
  changes: Partial<Record<ChangeKind, ChangeBullet[]>>;
}

export const RELEASES: Release[] = [
  {
    version: '1.1.0',
    date: null,
    summary: 'Guided help, easier navigation, code references, WireWise project files and clearer diagrams.',
    changes: {
      new: [
        { lead: 'New Installation Guide.', text: 'Six short steps that start on your first launch.' },
        { lead: 'How to Use panel and Update Logs.', text: 'A guide and the notes for every release, under Help.' },
        { lead: 'Pan tool, Trackpad mode and shortcuts.', text: 'Move around without a clickable scroll wheel, and rebind any key.' },
        { lead: 'WireWise project files and sound switch.', text: 'The Windows app opens .wirewise files. More sounds, with a remembered on and off switch.' },
        { lead: 'Code References.', text: 'PEC and IEC values and rules, each with its source and how far it is confirmed.' },
      ],
      improved: [
        { lead: 'Control ladder.', text: 'A vertical IEC layout with shared trunks, path numbers and contact cross-references.' },
        { lead: 'Single-line diagram.', text: 'Supply, protection and loads are drawn in clear tiers.' },
        { lead: 'PLC view.', text: 'A monitor strip shows the inputs and outputs while the program runs.' },
        { lead: 'Windows menu.', text: 'Help has the same guide, references and release notes as the app.' },
        { lead: 'Code Inspector.', text: 'Mandatory and advisory findings are separated, and each clause opens its rule. Voltage drop is advice.' },
      ],
      fixed: [
        { lead: 'Standard menu.', text: 'IEC 60364 is always listed at 50 Hz.' },
        { lead: 'Save standalone HTML.', text: 'The saved page from the web app now works offline.' },
        { lead: 'Download page on phones.', text: 'Open in browser is hidden where the editor is not available.' },
        { lead: 'Breaker limits.', text: 'Corrected to 70 A for PEC 22 mm², and 50 A and 63 A for IEC 10 and 16 mm².' },
      ],
    },
  },
  {
    version: '1.0.2',
    date: '2026-11-22',
    summary: 'A much smaller Windows app and a new download page.',
    changes: {
      new: [{ lead: 'Download page.', text: 'The website offers the installer, the portable file and the browser app.' }],
      improved: [
        { lead: 'Windows app.', text: 'Rebuilt on Tauri, so the download is far smaller.' },
        { lead: 'Logo.', text: 'WireWise has a new mark in the app and on the website.' },
      ],
      fixed: [{ lead: 'Cached logo.', text: 'Browsers no longer keep showing the old icon.' }],
    },
  },
  {
    version: '1.0.1',
    date: '2026-11-21',
    summary: 'Smarter search, device details and roomier example labs.',
    changes: {
      new: [
        { lead: 'Lab search.', text: 'Find an example wiring by title, objective or device name.' },
        { lead: 'Component details.', text: 'The info button in the Library opens ratings and terminals.' },
      ],
      improved: [
        { lead: 'Library search.', text: 'It understands short forms, synonyms and small typos.' },
        { lead: 'Example labs.', text: 'Wider layouts with straighter wires.' },
      ],
    },
  },
  {
    version: '1.0.0',
    date: '2026-11-20',
    summary: 'First Windows release.',
    changes: {
      new: [
        { lead: 'WireWise for Windows.', text: 'The simulator runs as a desktop app and checks for newer versions.' },
      ],
    },
  },
];
