/**
 * Public pages the standard packs cite. None is the code itself except the publishers' free previews.
 * Checked on SOURCES_CHECKED; pages can change or disappear after that.
 */
import type { Source } from './types';

export const SOURCES_CHECKED = '2026-11-28';

export const SOURCES = {
  oepSizing: {
    title: 'PEC conductor sizing, ampacity and voltage drop (study guide)',
    publisher: 'Open Exam Prep',
    url: 'https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/conductor-sizing-ampacity-voltage-drop',
  },
  oepOvercurrent: {
    title: 'PEC overcurrent protection and feeder design (study guide)',
    publisher: 'Open Exam Prep',
    url: 'https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/overcurrent-protection-branch-feeder-design',
  },
  oepGrounding: {
    title: 'PEC fundamentals, grounding and bonding (study guide)',
    publisher: 'Open Exam Prep',
    url: 'https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/pec-fundamentals-safety-grounding',
  },
  oepWiring: {
    title: 'PEC equipment installation and wiring methods (study guide)',
    publisher: 'Open Exam Prep',
    url: 'https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-pec2-equipment-utility-systems/pec-equipment-installation-wiring-methods',
  },
  oepNec60: {
    title: 'NEC conductor insulations and ampacity (study guide)',
    publisher: 'Open Exam Prep',
    url: 'https://open-exam-prep.com/study-guides/tx-electrician/wiring-methods-conductors-boxes/conductor-insulations-and-ampacity',
  },
  fePecIdent: {
    title: 'PEC 2017 Article 2.0, identification of grounded conductors (unofficial design guide)',
    publisher: 'Filipino Engineers Wiki',
    url: 'https://filipinoengineer.com/wiki/Philippine_Electrical_Code_2017_Part_1/Chapter_2._Wiring_and_Protection/Article_2.0_-_Use_And_Identification_Of_Grounded_Conductors',
  },
  fePecEdition: {
    title: 'Which standard governs? PEC 2017, NEC, IEC in the Philippines',
    publisher: 'Filipino Engineer',
    url: 'https://filipinoengineer.com/blog/2026/10/which-standard-governs-pec-2017-nec-iec-and-multi-standard-projects-in-the-philippines.html',
  },
  iec443Preview: {
    title: 'IEC 60364-4-43 edition 3.0 (2008), free preview with contents',
    publisher: 'VDE Verlag',
    url: 'https://vde-verlag.de/iec-normen/preview-pdf/info_iec60364-4-43%7Bed3.0%7Db.pdf',
  },
  iec552: {
    title: 'IEC 60364-5-52 consolidated edition 3.1 (2024)',
    publisher: 'IEC Webstore',
    url: 'https://webstore.iec.ch/en/publication/103734',
  },
  ecalAmpacity: {
    title: 'IEC 60364-5-52 Table B.52.2 reference current ratings',
    publisher: 'ECalPro',
    url: 'https://ecalpro.com/standards/iec-60364/table-b52-current-ratings',
  },
  ecalVoltageDrop: {
    title: 'IEC 60364 voltage drop method and Annex G limits',
    publisher: 'ECalPro',
    url: 'https://ecalpro.com/docs/voltage-drop-calculation-method',
  },
  voltimumOverload: {
    title: 'Overload protection requirements (UK article)',
    publisher: 'Voltimum',
    url: 'https://www.voltimum.co.uk/articles/overload-protection-requirements',
  },
  ietRcd: {
    title: 'Socket-outlets and 30 mA RCD protection, regulation 411.3.3 (BS 7671)',
    publisher: 'IET Wiring Matters',
    url: 'https://electrical.theiet.org/wiring-matters/years/2022/91-july-2022/mythbusters-8-socket-outlets-must-be-protected-by-a-30-ma-rcd/',
  },
  scolmoreBreaking: {
    title: 'Breaking capacity, regulation 434.5.1 (UK article)',
    publisher: 'Scolmore',
    url: 'https://scolmore.com/article/breaking-capacity/news',
  },
  iec553: {
    title: 'IEC 60364-5-53 preview (isolation and switching)',
    publisher: 'iTeh Standards',
    url: 'https://cdn.standards.iteh.ai/samples/28812/0ceb2407094d400ba1dcad3dc7ee3381/SIST-IEC-60364-5-53-2006.pdf',
  },
  iecColours: {
    title: 'IEC 60445 identification of conductors, standard listing',
    publisher: 'iTeh Standards',
    url: 'https://standards.iteh.ai/catalog/standards/iec/7275345f-6850-44bf-a57f-02870c0e23d2/iec-60445-2021',
  },
  kGuide: {
    title: 'Short-circuit protection and the adiabatic equation (guide)',
    publisher: 'NEN 1010 guides',
    url: 'https://nen.sulerr.com/en/guides/nen-1010/kortsluitbeveiliging-434',
  },
  vioxRatings: {
    title: 'Standard MCB sizes under IEC and NEC (vendor guide)',
    publisher: 'VIOX',
    url: 'https://viox.com/ru/standard-mcb-sizes/',
  },
} satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;
