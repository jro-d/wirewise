/**
 * The shape of a standard pack. Adding a code (NEC next) means adding its id to CodeStandard and writing one
 * pack: the Code Inspector and the References panel read everything standard-specific from here.
 */
import type { CodeStandard } from '../../types/electrical';
import type { WireGaugeStandard } from '../../types/codes';

/**
 * How well something is backed:
 * official   - the clause title was read in the publisher's own free preview of the standard
 * secondary  - a public page that is not the standard states it (study guide, vendor or trade article)
 * unverified - no public source confirms it: check the official book
 * advice     - engineering good practice, not a code rule
 */
export type VerificationStatus = 'official' | 'secondary' | 'unverified' | 'advice';

export interface Source {
  title: string;
  publisher: string;
  url: string;
}

export interface Citation {
  /** Clause or table as cited, or null when none is known */
  clause: string | null;
  /** Backing for the clause number */
  clauseStatus: VerificationStatus;
  /** Backing for the requirement or value itself */
  status: VerificationStatus;
  /** Keys of SOURCES */
  sources: string[];
  /** What the sources do and do not confirm */
  note?: string;
}

export type Severity = 'error' | 'warning' | 'info';

export type RuleId =
  | 'ampacity'
  | 'voltage_drop'
  | 'neutral_fuse'
  | 'receptacle_grounding'
  | 'appliance_grounding'
  | 'switched_neutral'
  | 'reversed_polarity'
  | 'neutral_feedthrough'
  | 'short_circuit'
  | 'motor_overload'
  | 'overload_contact'
  | 'interlock'
  | 'loose_terminal'
  | 'ct_open_secondary'
  | 'earth_resistance'
  | 'ac_dc_mix'
  | 'phase_protection'
  | 'socket_rcd'
  | 'conduit_fill'
  | 'open_neutral'
  | 'emergency_light'
  | 'interrupting_rating';

export interface RuleDef {
  title: string;
  /** The requirement in our own words (code text is copyrighted and is not copied) */
  requirement: string;
  /** error = mandatory violation. warning and info = advisory. */
  severity: Severity;
  cite: Citation;
  /** When the Code Inspector raises this rule at another severity */
  applied?: string;
}

export interface ColorRow {
  role: string;
  colour: string;
  cite: Citation;
}

export interface StandardPack {
  id: CodeStandard;
  /** Short name used in the app, e.g. "PEC 2017" */
  name: string;
  longName: string;
  /** What is known about the current edition */
  edition: Citation & { text: string };
  wires: WireGaugeStandard[];
  /** Backing for the ampacity column and for the largest breaker per size */
  ampacity: Citation & { basis: string };
  breakerLimit: Citation & { basis: string };
  breakerSizes: number[];
  breakerSizesCite: Citation;
  colors: ColorRow[];
  voltageDrop: {
    /** Advised limit for a branch / lighting circuit, and for the whole run / other uses */
    branchPercent: number;
    totalPercent: number;
    summary: string;
    /** Severity above the branch figure and above the total figure. Never 'error': these are advice. */
    overBranch: 'warning' | 'info';
    cite: Citation;
  };
  conduitFill: { rows: { conductors: string; percent: number }[]; cite: Citation } | null;
  /** Adiabatic constant for PVC-insulated copper */
  cableK: { value: number; cite: Citation };
  /** A single earth electrode above this resistance breaks a rule; null when no limit is confirmed */
  electrodeLimitOhms: number | null;
  rules: Record<RuleId, RuleDef>;
}
