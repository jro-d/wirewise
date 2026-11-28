/**
 * IEC 60364 pack. "official" means the clause title was read in a publisher's free preview; the paid text was
 * not read. "secondary" items come from the public pages in sources.ts, several about the UK standard BS 7671,
 * which follows the IEC clause numbering. Everything else is marked unverified.
 */
import type { Citation, StandardPack, VerificationStatus } from './types';
import type { SourceId } from './sources';

const cite = (
  clause: string | null,
  clauseStatus: VerificationStatus,
  status: VerificationStatus,
  sources: SourceId[] = [],
  note?: string
): Citation => ({ clause, clauseStatus, status, sources, note });

const unverified = (clause: string | null, note?: string) => cite(clause, 'unverified', 'unverified', [], note);

const overload = cite('IEC 60364-4-43 Cl. 433.1', 'official', 'secondary', ['iec443Preview', 'voltimumOverload'], 'Clause number read in the 2008 preview; a 2023 edition exists.');
const voltageDropCite = cite('IEC 60364-5-52 Cl. 525, Annex G', 'secondary', 'secondary', ['ecalVoltageDrop', 'iec552'], 'Annex G is informative. National rules may set other values.');
const singlePoleNeutral = cite(
  'IEC 60364-5-53 Cl. 530.3.2',
  'secondary',
  'secondary',
  ['iec553'],
  'Seen in a search excerpt; the preview itself could not be read. The 2022 European edition numbers this 530.4.3.'
);

export const IEC_PACK: StandardPack = {
  id: 'IEC',
  name: 'IEC 60364',
  longName: 'IEC 60364, low-voltage electrical installations',
  edition: {
    ...cite(null, 'unverified', 'secondary', ['iec552']),
    text: 'IEC 60364 is published in parts with their own editions. Part 5-52 is at edition 3.1 (2024). Some clause numbers here are from earlier editions.',
  },
  wires: [
    { id: 'iec-1.5mm', name: '1.5 mm²', standard: 'IEC', crossSectionMm2: 1.5, ampacityCopper75C: 17.5, maxBreakerAmps: 16, resistanceOhmPerKm: 12.1, approxOuterDiameterMm: 2.8 },
    { id: 'iec-2.5mm', name: '2.5 mm²', standard: 'IEC', crossSectionMm2: 2.5, ampacityCopper75C: 24, maxBreakerAmps: 20, resistanceOhmPerKm: 7.41, approxOuterDiameterMm: 3.4 },
    { id: 'iec-4.0mm', name: '4.0 mm²', standard: 'IEC', crossSectionMm2: 4.0, ampacityCopper75C: 32, maxBreakerAmps: 32, resistanceOhmPerKm: 4.61, approxOuterDiameterMm: 4.1 },
    { id: 'iec-6.0mm', name: '6.0 mm²', standard: 'IEC', crossSectionMm2: 6.0, ampacityCopper75C: 41, maxBreakerAmps: 40, resistanceOhmPerKm: 3.08, approxOuterDiameterMm: 4.8 },
    { id: 'iec-10.0mm', name: '10.0 mm²', standard: 'IEC', crossSectionMm2: 10.0, ampacityCopper75C: 57, maxBreakerAmps: 50, resistanceOhmPerKm: 1.83, approxOuterDiameterMm: 6.0 },
    { id: 'iec-16.0mm', name: '16.0 mm²', standard: 'IEC', crossSectionMm2: 16.0, ampacityCopper75C: 76, maxBreakerAmps: 63, resistanceOhmPerKm: 1.15, approxOuterDiameterMm: 7.2 },
  ],
  ampacity: {
    ...cite('IEC 60364-5-52 Table B.52.2', 'secondary', 'secondary', ['ecalAmpacity'], 'Three loaded conductors (three-phase) carry less and are not covered. Resistance and outer diameter figures are not verified.'),
    basis: 'Copper, PVC, method B1, two loaded conductors, 30 °C air',
  },
  breakerLimit: { ...overload, basis: 'The largest standard rating that does not exceed the ampacity (In ≤ Iz).' },
  breakerSizes: [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400],
  breakerSizesCite: cite('IEC 60898-1 rated currents', 'unverified', 'secondary', ['vioxRatings'], 'The source covers ratings up to 125 A; larger values are not verified.'),
  colors: [
    { role: 'Line L1, L2, L3', colour: 'Brown, black, grey', cite: unverified('IEC 60445', 'Widely published; the pages checked could not be opened.') },
    { role: 'Neutral N', colour: 'Blue', cite: unverified('IEC 60445') },
    { role: 'Protective conductor PE', colour: 'Green-and-yellow', cite: unverified('IEC 60445') },
  ],
  voltageDrop: {
    branchPercent: 3,
    totalPercent: 5,
    summary: 'Advice from an informative annex: 3% for lighting and 5% for other uses, on a public supply.',
    overBranch: 'info',
    cite: voltageDropCite,
  },
  conduitFill: null,
  cableK: { value: 115, cite: cite('IEC 60364-4-43 Table 43A', 'official', 'secondary', ['iec443Preview', 'kGuide'], 'The table title was read in the preview; the value was seen in a search excerpt.') },
  electrodeLimitOhms: null,
  rules: {
    ampacity: { title: 'Breaker within the conductor rating', severity: 'error', cite: overload, requirement: 'The breaker rating must be at least the design current and no more than the current-carrying capacity of the conductor (Ib ≤ In ≤ Iz).' },
    voltage_drop: { title: 'Voltage drop', severity: 'warning', cite: voltageDropCite, requirement: 'Advised: up to 3% for lighting and 5% for other uses. The annex is informative, not a requirement.', applied: 'Shown as information above 3% and as a warning above 5%. Never mandatory.' },
    neutral_fuse: { title: 'Fuse in the neutral', severity: 'error', cite: singlePoleNeutral, requirement: 'A single-pole device, fuses included, may not be put in the neutral. A single-phase circuit may be treated differently when residual current protection is on the supply side.', applied: 'Advisory when a 30 mA RCD is on the supply side.' },
    receptacle_grounding: { title: 'Socket-outlet protective conductor', severity: 'warning', cite: unverified('IEC 60364-4-41 Cl. 411.3.1.1'), requirement: 'Connect the earth terminal of each socket-outlet to the protective conductor.' },
    appliance_grounding: { title: 'Protective earthing of exposed metal', severity: 'error', cite: unverified('IEC 60364-4-41 Cl. 411.3.1.1'), requirement: 'Exposed conductive parts must be connected to a protective conductor.' },
    switched_neutral: { title: 'Switch in the neutral', severity: 'error', cite: singlePoleNeutral, requirement: 'A single-pole switch belongs in the line conductor, not the neutral.' },
    reversed_polarity: { title: 'Socket-outlet polarity', severity: 'error', cite: unverified('IEC 60364-5-53'), requirement: 'Line and neutral must reach their own terminals.' },
    neutral_feedthrough: { title: 'Neutral fed through a socket-outlet', severity: 'info', cite: cite(null, 'advice', 'advice'), requirement: 'Downstream neutral continuity should not depend on a socket-outlet.' },
    short_circuit: { title: 'Short circuit', severity: 'error', cite: cite('IEC 60364-4-43 Cl. 434', 'official', 'official', ['iec443Preview']), requirement: 'Protective devices must disconnect a short circuit; a direct fault must never be wired in.' },
    motor_overload: { title: 'Motor overheating protection', severity: 'warning', cite: unverified('IEC 60204-1 Cl. 7.3'), requirement: 'A motor needs protection against overheating.' },
    overload_contact: { title: 'Overload trip contact in the control circuit', severity: 'error', cite: unverified('IEC 60947-4-1'), requirement: 'The overload relay trip contact must drop out the contactor.' },
    interlock: { title: 'Reversing interlock', severity: 'error', cite: unverified('IEC 60204-1 Cl. 9.3.4'), requirement: 'Contactors that would short the supply if both closed must be interlocked.' },
    loose_terminal: { title: 'Loose terminal', severity: 'warning', cite: unverified('IEC 60364-4-42'), requirement: 'Terminations must be tight: a loose one arcs and heats.' },
    ct_open_secondary: { title: 'Open current transformer secondary', severity: 'error', cite: unverified('IEC 61869-2'), requirement: 'A current transformer secondary must not be open while the primary carries current.' },
    earth_resistance: { title: 'Earth electrode resistance', severity: 'info', cite: cite(null, 'advice', 'advice', [], 'No IEC limit is applied: 25 Ω is a rule of thumb.'), requirement: 'A high electrode resistance weakens earth-fault protection.' },
    ac_dc_mix: { title: 'AC and DC circuits joined', severity: 'error', cite: unverified('IEC 60204-1'), requirement: 'Extra-low-voltage DC control wiring must stay separate from AC line and neutral.' },
    phase_protection: { title: 'Motor phase protection', severity: 'info', cite: cite(null, 'advice', 'advice'), requirement: 'A phase monitor guards a motor against a lost or swapped phase.' },
    socket_rcd: { title: '30 mA RCD for socket-outlets', severity: 'error', cite: cite('IEC 60364-4-41 Cl. 411.3.3', 'secondary', 'secondary', ['ietRcd'], 'Read in an article about BS 7671, which follows this clause.'), requirement: 'Socket-outlets rated up to 32 A need additional protection by an RCD of 30 mA or less.', applied: 'Mandatory when the project has socket-outlets. With only a water heater or air conditioner it is an advisory.' },
    conduit_fill: { title: 'Conduit fill', severity: 'warning', cite: unverified(null, 'No IEC fill percentage was confirmed; 40% is used as a guide.'), requirement: 'Leave room in a conduit so cables can be drawn in and can cool.' },
    open_neutral: { title: 'Open neutral', severity: 'error', cite: unverified('IEC 60364-4-41'), requirement: 'The neutral must be continuous back to the source.' },
    emergency_light: { title: 'Emergency light supply', severity: 'warning', cite: unverified('IEC 60364-5-56'), requirement: 'Feed emergency luminaires from an unswitched conductor.' },
    interrupting_rating: { title: 'Breaking capacity', severity: 'error', cite: cite('IEC 60364-4-43 Cl. 434.5.1', 'secondary', 'secondary', ['scolmoreBreaking'], 'Read on a UK page that does not name its standard; the 2023 edition renumbers this.'), requirement: 'The breaking capacity of a protective device must be at least the prospective fault current where it is installed.', applied: 'A fault current above 80% of the rating is flagged as an advisory.' },
  },
};
