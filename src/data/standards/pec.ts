/**
 * Philippine Electrical Code pack. Nothing here was read in the official PEC 2017 text: "secondary" items come
 * from the public pages in sources.ts, and everything else is marked unverified.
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

const secondary = (clause: string, sources: SourceId[], note?: string) => cite(clause, 'secondary', 'secondary', sources, note);
const unverified = (clause: string | null, note?: string) => cite(clause, 'unverified', 'unverified', [], note);

const breakerLimit = secondary(
  'PEC 2.40.1.4(D), 2.40.1.4(B), 3.10.1.14',
  ['oepOvercurrent', 'oepSizing', 'oepNec60'],
  'The 60 °C ampacities used for 8.0 mm² and larger come from an NEC table.'
);
const voltageDropCite = cite('PEC voltage drop fine print notes', 'unverified', 'secondary', ['oepSizing'], 'The section number is not confirmed.');
const conduitCite = secondary('PEC Table 10.1.1.1', ['oepWiring']);

export const PEC_PACK: StandardPack = {
  id: 'PEC',
  name: 'PEC 2017',
  longName: 'Philippine Electrical Code, Part 1',
  edition: {
    ...cite(null, 'unverified', 'secondary', ['fePecEdition']),
    text: 'Part 1: 2017 is the latest edition found. A revision has been discussed; no newer edition was confirmed.',
  },
  wires: [
    { id: 'pec-14awg', name: '14 AWG (2.0 mm²)', standard: 'PEC', crossSectionMm2: 2.08, awgEquivalent: '14 AWG', ampacityCopper75C: 20, maxBreakerAmps: 15, resistanceOhmPerKm: 10.15, approxOuterDiameterMm: 3.0 },
    { id: 'pec-12awg', name: '12 AWG (3.5 mm²)', standard: 'PEC', crossSectionMm2: 3.31, awgEquivalent: '12 AWG', ampacityCopper75C: 25, maxBreakerAmps: 20, resistanceOhmPerKm: 6.38, approxOuterDiameterMm: 3.5 },
    { id: 'pec-10awg', name: '10 AWG (5.5 mm²)', standard: 'PEC', crossSectionMm2: 5.26, awgEquivalent: '10 AWG', ampacityCopper75C: 35, maxBreakerAmps: 30, resistanceOhmPerKm: 4.01, approxOuterDiameterMm: 4.3 },
    { id: 'pec-8awg', name: '8 AWG (8.0 mm²)', standard: 'PEC', crossSectionMm2: 8.37, awgEquivalent: '8 AWG', ampacityCopper75C: 50, maxBreakerAmps: 40, resistanceOhmPerKm: 2.52, approxOuterDiameterMm: 5.5 },
    { id: 'pec-6awg', name: '6 AWG (14 mm²)', standard: 'PEC', crossSectionMm2: 13.3, awgEquivalent: '6 AWG', ampacityCopper75C: 65, maxBreakerAmps: 60, resistanceOhmPerKm: 1.58, approxOuterDiameterMm: 6.8 },
    { id: 'pec-4awg', name: '4 AWG (22 mm²)', standard: 'PEC', crossSectionMm2: 21.2, awgEquivalent: '4 AWG', ampacityCopper75C: 85, maxBreakerAmps: 70, resistanceOhmPerKm: 0.99, approxOuterDiameterMm: 8.2 },
  ],
  ampacity: {
    ...cite('PEC Table 3.10.2.6(B)(16)', 'unverified', 'secondary', ['oepSizing'], 'Resistance and outer diameter figures are not verified.'),
    basis: 'Copper, 75 °C column',
  },
  breakerLimit: {
    ...breakerLimit,
    basis: '2.0 to 5.5 mm²: small-conductor limit. Larger sizes: 60 °C ampacity (terminals of 100 A or less, unless marked 75 °C), rounded up to the next standard rating.',
  },
  breakerSizes: [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 600],
  breakerSizesCite: secondary('PEC 2.40.1.6', ['oepOvercurrent']),
  colors: [
    { role: 'Neutral (grounded conductor)', colour: 'White or gray', cite: secondary('PEC 2.0.1.6', ['fePecIdent']) },
    { role: 'Equipment grounding conductor', colour: 'Green, or green with yellow stripes', cite: unverified(null) },
    { role: 'Line (ungrounded) conductors', colour: 'Not white, gray or green. Red, black and blue are common.', cite: unverified(null) },
  ],
  voltageDrop: {
    branchPercent: 3,
    totalPercent: 5,
    summary: 'Advice, not a requirement: up to 3% on a branch circuit or feeder, and 5% in total to the farthest outlet.',
    overBranch: 'warning',
    cite: voltageDropCite,
  },
  conduitFill: {
    rows: [
      { conductors: '1', percent: 53 },
      { conductors: '2', percent: 31 },
      { conductors: '3 or more', percent: 40 },
    ],
    cite: conduitCite,
  },
  cableK: { value: 115, cite: unverified(null, 'The value usually quoted for PVC-insulated copper.') },
  electrodeLimitOhms: 25,
  rules: {
    ampacity: { title: 'Breaker no larger than the conductor allows', severity: 'error', cite: breakerLimit, requirement: 'A breaker may not exceed the limit for its conductor: 15 A on 2.0 mm², 20 A on 3.5 mm² and 30 A on 5.5 mm². Larger conductors are limited by their ampacity at the terminal temperature.' },
    voltage_drop: { title: 'Voltage drop', severity: 'warning', cite: voltageDropCite, requirement: 'Advised: up to 3% on a branch circuit and 5% in total. Fine print notes are not enforceable requirements.', applied: 'Shown as an advisory warning above 3% and above 5%. Never mandatory.' },
    neutral_fuse: { title: 'Fuse in the neutral', severity: 'warning', cite: unverified(null, 'The NEC (240.22) bars an overcurrent device in the grounded conductor unless it opens every conductor. The PEC section is not confirmed.'), requirement: 'Do not fuse the grounded conductor on its own: a blown neutral leaves the load live.' },
    receptacle_grounding: { title: 'Receptacle grounding', severity: 'warning', cite: unverified('PEC 2.50.6.13'), requirement: 'Connect the grounding terminal of each receptacle to the equipment grounding conductor.' },
    appliance_grounding: { title: 'Equipment grounding of metal enclosures', severity: 'error', cite: cite('PEC 2.50', 'unverified', 'secondary', ['oepGrounding']), requirement: 'Metal enclosures, motor frames, panelboards and appliance cabinets must be connected to an equipment grounding conductor.' },
    switched_neutral: { title: 'Switch in the neutral', severity: 'error', cite: unverified('PEC 4.4.1.2', 'The matching NEC rule (404.2) says a switch may not open the grounded conductor on its own.'), requirement: 'A switch must break the line conductor. It may not open the neutral unless it opens every circuit conductor together.' },
    reversed_polarity: { title: 'Receptacle polarity', severity: 'error', cite: unverified('PEC 2.0.1.10'), requirement: 'Line and neutral must reach their own terminals.' },
    neutral_feedthrough: { title: 'Neutral fed through a receptacle', severity: 'info', cite: unverified('PEC 3.0.1.13(B)', 'The matching NEC rule applies to multiwire branch circuits.'), requirement: 'Downstream neutral continuity should not depend on a receptacle.' },
    short_circuit: { title: 'Short circuit', severity: 'error', cite: unverified('PEC 2.40.1.1'), requirement: 'A direct fault between conductors must never be wired in.' },
    motor_overload: { title: 'Motor overload protection', severity: 'warning', cite: unverified('PEC 4.30.3.2', 'The matching NEC rule (430.32) requires a separate overload device set from the nameplate current.'), requirement: 'A motor needs running overload protection.' },
    overload_contact: { title: 'Overload trip contact in the control circuit', severity: 'error', cite: unverified('PEC 4.30.3.32'), requirement: 'The overload relay trip contact must drop out the contactor.' },
    interlock: { title: 'Reversing interlock', severity: 'error', cite: unverified('PEC 4.30.7'), requirement: 'Contactors that would short the supply if both closed must be interlocked.' },
    loose_terminal: { title: 'Loose terminal', severity: 'warning', cite: unverified(null), requirement: 'Terminations must be tight: a loose one arcs and heats.' },
    ct_open_secondary: { title: 'Open current transformer secondary', severity: 'error', cite: unverified('IEC 61869-2'), requirement: 'A current transformer secondary must not be open while the primary carries current.' },
    earth_resistance: { title: 'Single earth electrode resistance', severity: 'error', cite: secondary('PEC 2.50.3.7', ['oepGrounding']), requirement: 'A single rod, pipe or plate electrode above 25 Ω to earth must be supplemented by one more electrode, at least 1.8 m away.', applied: 'Mandatory when the project has one earth pit above 25 Ω. With two or more pits it is shown as information.' },
    ac_dc_mix: { title: 'AC and DC circuits joined', severity: 'error', cite: unverified('IEC 60204-1'), requirement: 'Extra-low-voltage DC control wiring must stay separate from AC line and neutral.' },
    phase_protection: { title: 'Motor phase protection', severity: 'info', cite: cite(null, 'advice', 'advice'), requirement: 'A phase monitor guards a motor against a lost or swapped phase.' },
    socket_rcd: { title: 'Ground-fault (GFCI) protection', severity: 'warning', cite: cite('PEC 2.10.1.8', 'unverified', 'secondary', ['oepGrounding']), requirement: 'GFCI protection is required for receptacles in listed places such as bathrooms, near kitchen sinks, outdoors, laundry areas and wet basements. WireWise does not know where a receptacle is, so it advises.' },
    conduit_fill: { title: 'Conduit fill', severity: 'warning', cite: conduitCite, requirement: 'Conductors may fill at most 53% (one), 31% (two) or 40% (three or more) of a raceway. WireWise estimates the fill, so it advises.' },
    open_neutral: { title: 'Open neutral', severity: 'error', cite: unverified('PEC 3.0.1.13'), requirement: 'The neutral must be continuous back to the source.' },
    emergency_light: { title: 'Emergency light supply', severity: 'warning', cite: unverified(null), requirement: 'Feed emergency luminaires from an unswitched conductor.' },
    interrupting_rating: { title: 'Interrupting rating', severity: 'error', cite: secondary('PEC 1.10.1.9', ['oepOvercurrent']), requirement: 'A protective device must be able to interrupt the fault current available at its line terminals.', applied: 'A fault current above 80% of the rating is flagged as an advisory.' },
  },
};
