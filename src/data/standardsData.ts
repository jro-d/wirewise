import { WireGaugeStandard, ConduitFillStandard } from '../types/codes';
import { CodeStandard } from '../types/electrical';
import { STANDARDS } from './standards';

/**
 * Data that is not a cited code value: drawing colours, conduit sizes for the fill estimate, default gauges and
 * the blank demand factors. Conductor ratings, breaker sizes and rules live in the packs under ./standards.
 */

export const CONDUIT_FILL_STANDARDS: ConduitFillStandard[] = [
  {
    tradeSizeInches: '1/2"',
    metricMm: 20,
    internalAreaMm2: 196,
    maxFillPercent1Wire: 53,
    maxFillPercent2Wires: 31,
    maxFillPercent3PlusWires: 40,
  },
  {
    tradeSizeInches: '3/4"',
    metricMm: 25,
    internalAreaMm2: 343,
    maxFillPercent1Wire: 53,
    maxFillPercent2Wires: 31,
    maxFillPercent3PlusWires: 40,
  },
  {
    tradeSizeInches: '1"',
    metricMm: 32,
    internalAreaMm2: 556,
    maxFillPercent1Wire: 53,
    maxFillPercent2Wires: 31,
    maxFillPercent3PlusWires: 40,
  },
  {
    tradeSizeInches: '1-1/4"',
    metricMm: 40,
    internalAreaMm2: 962,
    maxFillPercent1Wire: 53,
    maxFillPercent2Wires: 31,
    maxFillPercent3PlusWires: 40,
  }
];

export const COLOR_STANDARDS = {
  PEC: {
    phase1: '#dc2626', // Red (or Black)
    phase2: '#2563eb', // Blue
    phase3: '#1e293b', // Black
    neutral: '#94a3b8', // White / Off-white (rendered light gray for canvas visibility)
    neutralDisplay: '#f8fafc',
    earth: '#16a34a',   // Green
    switched: '#d97706',// Yellow / Amber
    names: {
      phase1: 'Hot (Line 1 - Red/Black)',
      phase2: 'Hot (Line 2 - Blue)',
      phase3: 'Hot (Line 3 - Black)',
      neutral: 'Neutral (White/Gray)',
      earth: 'Ground / EGC (Green)',
      switched: 'Switched Hot (Yellow/Red)'
    }
  },
  IEC: {
    phase1: '#854d0e', // Brown
    phase2: '#1e293b', // Black
    phase3: '#64748b', // Grey
    neutral: '#2563eb', // Blue
    neutralDisplay: '#38bdf8',
    earth: '#15803d',   // Green / Yellow
    switched: '#f59e0b',// Amber / Switched
    names: {
      phase1: 'Phase L1 (Brown)',
      phase2: 'Phase L2 (Black)',
      phase3: 'Phase L3 (Grey)',
      neutral: 'Neutral N (Blue)',
      earth: 'Protective Earth PE (Green/Yellow)',
      switched: 'Switched Phase'
    }
  }
};

export function getWireStandards(standard: CodeStandard): WireGaugeStandard[] {
  return STANDARDS[standard].wires;
}

export function getDefaultWireGauge(standard: CodeStandard, circuitType: 'lighting' | 'socket' | 'appliance' | 'feeder'): string {
  if (standard === 'PEC') {
    switch (circuitType) {
      case 'lighting': return '14 AWG (2.0 mm²)';
      case 'socket': return '12 AWG (3.5 mm²)';
      case 'appliance': return '10 AWG (5.5 mm²)';
      case 'feeder': return '8 AWG (8.0 mm²)';
    }
  } else {
    switch (circuitType) {
      case 'lighting': return '1.5 mm²';
      case 'socket': return '2.5 mm²';
      case 'appliance': return '4.0 mm²';
      case 'feeder': return '10.0 mm²';
    }
  }
}

/**
 * Demand factors by load type. These are DATA for the user to fill in, not code: every value is left empty
 * (null) because the factors and their clauses have not been verified. The Load Schedule shows "set demand
 * factors" while any is empty and the user can type their own in the project (project.loadSchedule).
 */
export const DEMAND_FACTORS: Record<string, { factor: number | null; source: string; needsVerification: true }> = {
  lighting: { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
  receptacle: { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
  appliance: { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
  'air conditioner': { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
  'water heater': { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
  motor: { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
  range: { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
  'ev charger': { factor: null, source: 'Enter the demand factor and clause from your copy of the code', needsVerification: true },
};
