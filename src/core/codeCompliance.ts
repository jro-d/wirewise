import { ElectricalDevice, ElectricalWire, CodeStandard } from '../types/electrical';
import { CodeViolation, ElectricalAnalysisReport } from '../types/codes';
import { STANDARDS, citeLabel, type RuleId } from '../data/standards';
import { getWireStandards, CONDUIT_FILL_STANDARDS } from '../data/standardsData';
import { SolvedCircuit } from './circuitSolver';
import { parsePhysicalLadder } from './ladderEngine';
import { findAcDcCrossWires } from './dcDomain';
import { EARTH_NOTE_OHMS } from './instruments';
import { checkInterruptingRatings, formatKa, seriesLinks, type FaultLevels } from './shortCircuit';

/** Devices that live inside a distribution board or motor control enclosure (internal panel jumpers, not branch conduit runs) */
const PANEL_DEVICE_TYPES = new Set([
  'source_3phase_440v',
  'kwh_meter_1p',
  'kwh_meter_3p',
  'net_meter',
  'transfer_switch_manual',
  'dc_isolator',
  'capacitor_bank_3p',
  'pf_controller',
  'shore_connection_box',
  'ground_detection_lamps',
  'synchroscope',
  'reverse_power_relay',
  'preferential_trip_relay',
  'service_disconnect_2p',
  'rcd_2p',
  'rcbo_1pn',
  'spd_surge',
  'mcb_1p',
  'mcb_2p',
  'mcb_3p',
  'earth_busbar',
  'neutral_busbar',
  'contactor_3p',
  'thermal_overload_relay',
  'timer_relay',
  'selector_hoa',
  'limit_switch',
  'control_transformer',
  'push_button_station',
  'push_button_fwd_rev',
  'push_button_estop',
  'pilot_light_indicator',
  'industrial_relay_dpdt',
  'plc_micro_controller',
  'rcd_4p',
  'afdd_1pn',
  'mccb_3p',
  'mpcb_3p',
  'rotary_isolator_3p',
  'voltage_relay',
  'earth_leakage_relay',
  'ptc_relay',
  'core_balance_ct',
  'current_transformer',
  'panel_ammeter',
  'voltmeter_selector',
  'terminal_block',
  'distribution_block',
]);

/** Devices that count as overcurrent protection for the conductor they feed (breakers and fuses alike) */
const OVERCURRENT_PROTECTION_TYPES = new Set([
  'mcb_1p',
  'mcb_2p',
  'mcb_3p',
  'service_disconnect_2p',
  'safety_breaker_2p',
  'fuse_holder_1p',
  'fuse_switch_disconnector_3p',
  'rcbo_1pn',
  'afdd_1pn',
  'mccb_3p',
  'mpcb_3p',
]);

/** Devices that give 30 mA earth-leakage protection to the circuits they feed */
const RCD_PROTECTION_TYPES = new Set(['rcd_2p', 'rcd_4p', 'rcbo_1pn', 'gfci_receptacle']);

/** Types that carry a feed through (box, splice) when looking for a switch in a supply path. */
const FEED_THROUGH_TYPES = new Set(['junction_box_4way', 'junction_box_octagonal_orange', 'splice_wire_nut', 'lever_connector_3p', 'utility_box_surface_pvc', 'terminal_block', 'distribution_block']);
const WALL_SWITCH_TYPES = new Set(['switch_1gang', 'switch_2gang', 'switch_3gang', 'switch_3way', 'switch_4way', 'dimmer_switch', 'modular_combo_plate']);

/** A wall switch in the supply of `dev` (walking back from its L terminal through boxes and splices), or null. */
function findSwitchInFeed(dev: ElectricalDevice, devices: ElectricalDevice[], wires: ElectricalWire[]): ElectricalDevice | null {
  const seen = new Set<string>();
  const walk = (devId: string, terminalId: string): ElectricalDevice | null => {
    const key = `${devId}:${terminalId}`;
    if (seen.has(key)) return null;
    seen.add(key);
    for (const w of wires) {
      let otherDev: string | null = null;
      if (w.fromDeviceId === devId && w.fromTerminalId === terminalId) otherDev = w.toDeviceId;
      else if (w.toDeviceId === devId && w.toTerminalId === terminalId) otherDev = w.fromDeviceId;
      if (!otherDev || otherDev === devId) continue;
      const other = devices.find(d => d.id === otherDev);
      if (!other) continue;
      if (WALL_SWITCH_TYPES.has(other.type)) return other;
      if (FEED_THROUGH_TYPES.has(other.type)) {
        for (const t of other.terminals) {
          const hit = walk(other.id, t.id);
          if (hit) return hit;
        }
      }
    }
    return null;
  };
  return walk(dev.id, 'l');
}

/**
 * True when a 30 mA residual current device lies between the supply and this device: walks from its input
 * terminals through wires and pass-through devices until it meets one.
 */
function isRcdOnSupplySide(dev: ElectricalDevice, devices: ElectricalDevice[], wires: ElectricalWire[]): boolean {
  const byId = new Map(devices.map(d => [d.id, d]));
  const queue = dev.terminals.filter(t => /^(in|l1|l2|l3)/.test(t.id)).map(t => [dev.id, t.id]);
  const seen = new Set(queue.map(([d, t]) => `${d}:${t}`));
  const visit = (devId: string, terminalId: string) => {
    const key = `${devId}:${terminalId}`;
    if (seen.has(key)) return;
    seen.add(key);
    queue.push([devId, terminalId]);
  };
  while (queue.length) {
    const [devId, terminalId] = queue.shift()!;
    const here = byId.get(devId);
    if (here && here.id !== dev.id) {
      // Reached at its load side, a device sits between the supply and the start: go on upstream through it
      const atLoadSide = /^(out|load|t[123])/.test(terminalId);
      if (atLoadSide && RCD_PROTECTION_TYPES.has(here.type) && !(Number(here.state.sensitivityMa) > 30)) return true;
      const joinsAll = here.category === 'busbar' || here.type === 'terminal_block' || here.type === 'distribution_block';
      if (atLoadSide || joinsAll) {
        for (const [a, b] of seriesLinks(here)) {
          if (a === terminalId) visit(devId, b);
          if (b === terminalId) visit(devId, a);
        }
      }
    }
    for (const w of wires) {
      if (w.fromDeviceId === devId && w.fromTerminalId === terminalId) visit(w.toDeviceId, w.toTerminalId);
      if (w.toDeviceId === devId && w.toTerminalId === terminalId) visit(w.fromDeviceId, w.fromTerminalId);
    }
  }
  return false;
}

type Finding = Omit<CodeViolation, 'codeStandard' | 'ruleId' | 'severity' | 'articleRef' | 'status' | 'clauseStatus'> & {
  /** Only when the circumstances change how serious this rule is */
  severity?: CodeViolation['severity'];
};

export function analyzeCodeCompliance(
  devices: ElectricalDevice[],
  wires: ElectricalWire[],
  solved: SolvedCircuit,
  standard: CodeStandard = 'PEC',
  gridVoltage: number = 230,
  faultLevels?: FaultLevels | null
): ElectricalAnalysisReport {
  const violations: CodeViolation[] = [];
  const wireStandards = getWireStandards(standard);
  const pack = STANDARDS[standard];
  // Severity, clause and verification status come from the standard's pack, so a new code needs no change here
  const report = (ruleId: RuleId, finding: Finding) => {
    const rule = pack.rules[ruleId];
    violations.push({
      ...finding,
      codeStandard: standard,
      ruleId,
      severity: finding.severity ?? rule.severity,
      articleRef: citeLabel(pack, rule.cite),
      status: rule.cite.status,
      clauseStatus: rule.cite.clauseStatus,
    });
  };

  // 1. Wire sizing and overcurrent protection
  for (const wire of wires) {
    const fromDev = devices.find(d => d.id === wire.fromDeviceId);
    const toDev = devices.find(d => d.id === wire.toDeviceId);

    // Find protecting upstream breaker
    const breaker = [fromDev, toDev].find(d => d && OVERCURRENT_PROTECTION_TYPES.has(d.type));
    const wireStd = wireStandards.find(s => s.name === wire.wireGauge) || wireStandards[0];

    // Shunt-trip and undervoltage-release coil leads are control wiring, not conductors the breaker protects
    const coilLead = [[wire.fromDeviceId, wire.fromTerminalId], [wire.toDeviceId, wire.toTerminalId]].some(([d, t]) => d === breaker?.id && /^(sht|uv)_a[12]$/.test(t));
    if (breaker && wireStd && !coilLead) {
      const breakerAmps = breaker.state.ratedAmps || 16;
      if (breakerAmps > wireStd.maxBreakerAmps) {
        report('ampacity', {
          id: `viol_ampacity_${wire.id}`,
          category: 'ampacity',
          title: 'Conductor Protected by Oversized Circuit Breaker',
          message: `Wire gauge ${wire.wireGauge} has maximum permissible protection of ${wireStd.maxBreakerAmps}A, but is connected to a ${breakerAmps}A breaker (${breaker.name || breaker.id}).`,
          affectedDeviceId: breaker.id,
          affectedWireId: wire.id,
          recommendation: `Upgrade the wire to at least ${wireStandards.find(s => s.maxBreakerAmps >= breakerAmps)?.name || 'a larger gauge'} or downsize the circuit breaker to ${wireStd.maxBreakerAmps}A.`
        });
      }
    }
  }

  // 2. Voltage drop: advice in both codes, so never an error
  let maxBranchVd = 0;
  for (const wire of wires) {
    const vdPercent = solved.wireVoltageDropPercents[wire.id] || 0;
    if (vdPercent > maxBranchVd) {
      maxBranchVd = vdPercent;
    }

    const { branchPercent, totalPercent, overBranch, summary } = pack.voltageDrop;
    if (vdPercent > branchPercent) {
      const wellOver = vdPercent > totalPercent;
      report('voltage_drop', {
        id: `viol_vd_${wire.id}`,
        severity: wellOver ? 'warning' : overBranch,
        category: 'voltage_drop',
        title: wellOver ? `Voltage Drop Above ${totalPercent}%` : `Voltage Drop Above ${branchPercent}%`,
        message: `Voltage drop along this wire is ${vdPercent.toFixed(2)}%. ${summary}`,
        affectedWireId: wire.id,
        recommendation: `Increase wire cross-sectional area or shorten the run distance to minimize $I^2R$ power loss.`
      });
    }
  }

  // A fuse or fuse switch in the neutral conductor of a TN system: a blown neutral fuse leaves the load live
  for (const dev of devices) {
    if (dev.type !== 'fuse_holder_1p' && dev.type !== 'fuse_switch_disconnector_3p') continue;
    const onNeutral = dev.terminals.some(t => solved.nodePotentials[`${dev.id}:${t.id}`] === 'neutral');
    if (!onNeutral) continue;
    const relaxed = pack.rules.neutral_fuse.severity === 'error' && isRcdOnSupplySide(dev, devices, wires);
    report('neutral_fuse', {
      id: `viol_neutral_fuse_${dev.id}`,
      severity: relaxed ? 'warning' : undefined,
      category: 'shock_hazard',
      hazardLevel: 'code_infraction',
      title: 'Fuse in the Neutral Conductor',
      message: `${dev.name || dev.id} sits in a neutral conductor of a TN system. If the neutral link blows or is removed, the load stays connected to the live conductor with no return path, so exposed parts can become live.`,
      affectedDeviceId: dev.id,
      recommendation: 'Protect the live conductors with fuses and carry the neutral through a solid link or a bus bar.'
    });
  }

  // 3. Grounding and bonding
  // Check sockets
  for (const dev of devices) {
    if (dev.type === 'socket_duplex' || dev.type === 'socket_schuko' || dev.type === 'modular_combo_plate') {
      const gndWire = wires.find(w => 
        (w.fromDeviceId === dev.id && (w.fromTerminalId === 'ground' || w.fromTerminalId === 'earth' || w.fromTerminalId === 'rec_pe')) || 
        (w.toDeviceId === dev.id && (w.toTerminalId === 'ground' || w.toTerminalId === 'earth' || w.toTerminalId === 'rec_pe'))
      );
      if (!gndWire) {
        report('receptacle_grounding', {
          id: `viol_gnd_${dev.id}`,
          category: 'grounding',
          title: 'Unconnected Equipment Grounding Conductor (EGC)',
          message: `Receptacle (${dev.name || dev.id}) is operating ungrounded without an Equipment Grounding Conductor connected to its ground screw.`,
          affectedDeviceId: dev.id,
          recommendation: 'Connect a green/green-yellow grounding conductor from this receptacle ground terminal to the distribution panel PE busbar.'
        });
      }

      // Neutral fed through a receptacle (educational guidance, PEC only)
      const hasNeutralFeedThrough = wires.some(w => 
        (w.fromDeviceId === dev.id && w.fromTerminalId === 'neutral_out') ||
        (w.toDeviceId === dev.id && w.toTerminalId === 'neutral_out')
      );
      if (hasNeutralFeedThrough && standard === 'PEC') {
        report('neutral_feedthrough', {
          id: `viol_daisy_${dev.id}`,
          category: 'polarity',
          title: 'Receptacle Neutral Feed-Through (Daisy-Chain Topology B)',
          message: `Receptacle (${dev.name || dev.id}) bridges neutral downstream via its terminal screws. If this device is pulled for servicing or a screw loosens, downstream loads will lose return continuity.`,
          affectedDeviceId: dev.id,
          recommendation: 'Consider System A (Pigtail Splice with wire nuts in an orange octagonal box) so downstream continuity does not depend on this receptacle body.'
        });
      }
    } else if (dev.type === 'appliance_water_heater' || dev.type === 'appliance_ac' || dev.type === 'pump_booster_1p' || dev.type === 'pump_booster_3p' || dev.type === 'motor_ac_industrial' || dev.type === 'motor_6lead_star_delta' || dev.type === 'safety_breaker_2p') {
      const gndWire = wires.find(w => 
        (w.fromDeviceId === dev.id && (w.fromTerminalId === 'ground' || w.fromTerminalId === 'pe')) || 
        (w.toDeviceId === dev.id && (w.toTerminalId === 'ground' || w.toTerminalId === 'pe'))
      );
      if (!gndWire) {
        report('appliance_grounding', {
          id: `viol_chassis_gnd_${dev.id}`,
          category: 'shock_hazard',
          hazardLevel: 'fatal_electrocution',
          title: `⚡ DEADLY TOUCH HAZARD: ${dev.name} Chassis Ungrounded`,
          message: `${dev.name} metal casing has no Equipment Grounding Conductor (EGC). In the event of internal insulation degradation or wet splash, touch voltage will reach lethal ${gridVoltage}V, causing fatal electrocution upon human touch!`,
          affectedDeviceId: dev.id,
          recommendation: 'Run an insulated green/green-yellow grounding conductor directly from the appliance ground terminal to the panel PE earth busbar.'
        });
      }
    }
  }

  // 4. Polarity and switched neutral
  // Check for Switched Neutral on single-pole switches
  for (const sw of devices) {
    if (sw.type === 'switch_1gang' || sw.type === 'modular_combo_plate') {
      const termL = sw.type === 'modular_combo_plate' ? 'sw_in' : 'l_in';
      const termSw = sw.type === 'modular_combo_plate' ? 'sw_out' : 'sw_out';
      const inPot = solved.nodePotentials[`${sw.id}:${termL}`];
      const outPot = solved.nodePotentials[`${sw.id}:${termSw}`];

      // If switch is connected to Neutral
      const isSwitchingNeutral = inPot === 'neutral' || outPot === 'neutral' || wires.some(w => 
        ((w.fromDeviceId === sw.id && w.fromTerminalId === termL) || (w.toDeviceId === sw.id && w.toTerminalId === termL)) &&
        (w.conductorRole === 'return_neutral' || w.color === '#0f172a' || w.color === '#2563eb')
      );

      if (isSwitchingNeutral) {
        report('switched_neutral', {
          id: `viol_switched_neutral_${sw.id}`,
          category: 'shock_hazard',
          hazardLevel: 'fatal_electrocution',
          title: '⚡ FATAL ELECTROCUTION HAZARD: Switched Neutral',
          message: `Single-pole switch (${sw.name || sw.id}) is interrupting the Neutral conductor instead of Phase! When switched OFF, the lamp socket threaded screw shell remains continuously energized at ${gridVoltage}V live, creating a fatal shock hazard during bulb replacement.`,
          affectedDeviceId: sw.id,
          recommendation: 'Interrupt the ungrounded Phase (Live) conductor with the switch. Wire the Neutral conductor continuously directly to the load.'
        });
      }
    } else if (sw.type === 'socket_duplex' || sw.type === 'socket_schuko') {
      // Check for Reversed Polarity
      const lPot = solved.nodePotentials[`${sw.id}:line`] || solved.nodePotentials[`${sw.id}:l_in`];
      const nPot = solved.nodePotentials[`${sw.id}:neutral`] || solved.nodePotentials[`${sw.id}:n_in`];

      // A Schuko plug is reversible, so line/neutral swapped at the receptacle is not a polarity fault
      if (sw.type !== 'socket_schuko' && lPot === 'neutral' && nPot === 'live') {
        report('reversed_polarity', {
          id: `viol_reversed_polarity_${sw.id}`,
          category: 'shock_hazard',
          hazardLevel: 'fatal_electrocution',
          title: '⚡ REVERSED POLARITY: Hot & Neutral Inverted on Receptacle',
          message: `Receptacle (${sw.name || sw.id}) has Phase connected to the Neutral terminal and Neutral connected to the Hot terminal. Internal appliance single-pole power switches will be on the neutral side, leaving appliance internals hot at ${gridVoltage}V even when turned off!`,
          affectedDeviceId: sw.id,
          recommendation: 'Swap the Line and Neutral conductors to ensure the wide slot / silver terminal is connected to Neutral.'
        });
      }
    }
  }

  // Check for Dead Short Circuit from solver
  if (solved.sparks.length > 0) {
    for (const spark of solved.sparks) {
      const isArc = spark.severity === 'arc_flash';
      report('short_circuit', {
        id: `viol_dead_short_${spark.id}`,
        category: 'shock_hazard',
        hazardLevel: 'fire_risk',
        title: isArc ? '💥 CRITICAL: Phase-to-Phase Arc Flash Fault' : '💥 CRITICAL: Direct Dead Short Circuit Fault Active',
        message: spark.message,
        recommendation: isArc
          ? 'Wire each reversing contactor coil through the other contactor\'s 21-22 NC auxiliary contact (electrical interlock) and release any forced test plungers before re-arming the 3P breaker.'
          : 'Disconnect the direct Phase-to-Neutral or Phase-to-Earth jumper before resetting the upstream circuit breaker.'
      });
    }
  }

  // 4b. Motor control: overload protection and reversing interlocks
  const motors = devices.filter(d => d.type === 'motor_ac_industrial' || d.type === 'pump_booster_3p' || d.type === 'motor_6lead_star_delta');
  const contactors = devices.filter(d => d.type === 'contactor_3p');
  const hasTor = devices.some(d => d.type === 'thermal_overload_relay' || d.type === 'mpcb_3p'); // an MPCB has the class 10 overload element built in
  if (motors.length > 0 && contactors.length > 0 && !hasTor) {
    report('motor_overload', {
      id: 'viol_motor_overload_missing',
      category: 'ampacity',
      title: 'Motor Running Overload Protection Missing',
      message: 'A contactor-controlled motor has no thermal overload relay. A locked rotor or single-phasing condition will overheat the windings before the MCB responds.',
      affectedDeviceId: motors[0].id,
      recommendation: 'Install a thermal overload relay (TOR) after the contactor, set its dial to the motor FLA and wire its 95-96 NC contact in series with the coil circuit.'
    });
  }
  // Series arcing at a loose terminal, and a CT secondary left open
  for (const dev of devices) {
    if (dev.state.looseTerminal && dev.state.arcing) {
      report('loose_terminal', {
        id: `viol_loose_terminal_${dev.id}`,
        category: 'ampacity',
        title: 'Loose Terminal Arcing (Fire Hazard)',
        message: `${dev.name || dev.id} has a loose terminal that is arcing under load. An ordinary breaker sees a normal current and will not trip; the heat can ignite surrounding material.`,
        affectedDeviceId: dev.id,
        recommendation: 'Re-torque the terminal. An arc-fault detection device (AFDD / AFCI) upstream trips on this kind of fault.'
      });
    }
    if (dev.type === 'current_transformer' && dev.state.openSecondary) {
      report('ct_open_secondary', {
        id: `viol_ct_open_secondary_${dev.id}`,
        category: 'shock_hazard',
        hazardLevel: 'touch_shock',
        title: 'Current Transformer With Open Secondary',
        message: `${dev.name || dev.id} carries primary current while its secondary S1-S2 is open. The secondary voltage climbs to a dangerous level and can destroy the CT.`,
        affectedDeviceId: dev.id,
        recommendation: 'Short S1-S2 with a shorting link or connect the ammeter across them before energizing the primary.'
      });
    }
  }
  // Earth electrodes: where the code sets a limit, a single electrode above it breaks the rule. Otherwise it is advice.
  const pits = devices.filter(d => d.type === 'ground_pit');
  for (const pit of pits) {
    const ohms = Number(pit.state.earthResistanceOhms);
    const limit = pack.electrodeLimitOhms;
    const level = limit ?? EARTH_NOTE_OHMS;
    if (!Number.isFinite(ohms) || ohms <= level) continue;
    const alone = limit !== null && pits.length === 1;
    report('earth_resistance', {
      id: `viol_high_earth_resistance_${pit.id}`,
      severity: alone ? pack.rules.earth_resistance.severity : 'info',
      category: 'grounding',
      title: alone ? 'Single Earth Electrode Above the Limit' : 'High Earth Electrode Resistance',
      message: alone
        ? `${pit.name || pit.id} measures ${ohms} Ω to earth. A single electrode above ${level} Ω must be supplemented by another one.`
        : limit !== null
          ? `${pit.name || pit.id} measures ${ohms} Ω to earth, above ${level} Ω. Another electrode is present: confirm that it is bonded and far enough away.`
          : `${pit.name || pit.id} measures ${ohms} Ω to earth, above the ${level} Ω rule-of-thumb level. Earth faults may not draw enough current to trip protection quickly.`,
      affectedDeviceId: pit.id,
      recommendation: alone
        ? 'Add a second electrode at least 1.8 m away and bond it, or lower the resistance of this one below the limit.'
        : 'Measure with the earth tester, then add rods, lengthen the rod or improve the soil contact.'
    });
  }
  // 24 V DC control wiring must never be joined to AC line / neutral conductors
  for (const x of findAcDcCrossWires(devices, wires)) {
    report('ac_dc_mix', {
      id: `viol_ac_dc_mix_${x.wire.id}`,
      category: 'polarity',
      title: 'AC and DC Circuits Connected',
      message: `${x.dcDevice.name || x.dcDevice.id} (24 V DC) is wired to the same net as ${x.acDevice.name || x.acDevice.id} (AC line / neutral). The two systems must stay separate; the 24 V supply shuts down and the DC devices can be destroyed.`,
      affectedDeviceId: x.dcDevice.id,
      affectedWireId: x.wire.id,
      recommendation: 'Remove the wire between the AC and DC sides. Use a relay (coil on DC, contacts on AC) to cross between the two.'
    });
  }
  // Information only: a motor with no phase-failure / phase-sequence protection
  if (motors.length > 0 && !devices.some(d => d.type === 'phase_monitor_relay')) {
    for (const motor of motors) {
      report('phase_protection', {
        id: `viol_motor_no_phase_protection_${motor.id}`,
        category: 'ampacity',
        title: 'Motor Without Phase Protection',
        message: `${motor.name || motor.id} has no phase-failure / phase-sequence relay. A lost phase leaves it single-phasing, and swapped phases reverse it, with nothing to stop the starter.`,
        affectedDeviceId: motor.id,
        recommendation: 'Consider a phase monitor relay in the control circuit so the starter only runs on a complete supply in the correct sequence.'
      });
    }
  }
  for (const tor of devices.filter(d => d.type === 'thermal_overload_relay')) {
    const ncWired = wires.some(w =>
      (w.fromDeviceId === tor.id && (w.fromTerminalId === 'nc_95' || w.fromTerminalId === 'nc_96')) ||
      (w.toDeviceId === tor.id && (w.toTerminalId === 'nc_95' || w.toTerminalId === 'nc_96'))
    );
    const mainWired = wires.some(w => w.fromDeviceId === tor.id || w.toDeviceId === tor.id);
    if (mainWired && !ncWired) {
      report('overload_contact', {
        id: `viol_tor_nc_${tor.id}`,
        category: 'ampacity',
        title: 'Overload Relay 95-96 Not in the Control Circuit',
        message: `${tor.name} carries motor current but its 95-96 trip contact is not wired — a thermal trip will never drop out the contactor.`,
        affectedDeviceId: tor.id,
        recommendation: 'Wire the control supply X1 → 95, then 96 → STOP button so an overload opens the coil circuit.'
      });
    }
  }

  // Conflicting contactor pairs: two contactors whose load terminals land on the exact same downstream terminals
  // (e.g. FOR vs REV on U1/V1/W1, or STAR vs DELTA on W2/U2/V2 — NOT Main KM1 vs KMY/KMD on separate winding ends)
  const loadSide = (c: ElectricalDevice) => {
    const keys = new Set<string>();
    for (const w of wires) {
      if (w.fromDeviceId === c.id && ['t1', 't2', 't3'].includes(w.fromTerminalId)) {
        keys.add(`${w.toDeviceId}:${w.toTerminalId}`);
      }
      if (w.toDeviceId === c.id && ['t1', 't2', 't3'].includes(w.toTerminalId)) {
        keys.add(`${w.fromDeviceId}:${w.fromTerminalId}`);
      }
    }
    return keys;
  };
  if (contactors.length >= 2) {
    const phys = parsePhysicalLadder(devices, wires);
    for (let i = 0; i < contactors.length; i++) {
      for (let j = i + 1; j < contactors.length; j++) {
        const a = contactors[i];
        const b = contactors[j];
        const la = loadSide(a);
        const shared = [...loadSide(b)].some(k => la.has(k));
        if (!shared) continue;
        const interlocked = (coil: ElectricalDevice, other: ElectricalDevice) => {
          const rung = phys.rungs.find(r => r.load.deviceId === coil.id && r.load.kind === 'COIL');
          if (!rung) return true; // coil not wired yet — nothing to check
          return rung.prePaths
            .map((pre, k) => [...pre, ...(rung.postPaths[k] || [])])
            .every(path => path.some(e => e.deviceId === other.id && e.contactKey === 'aux_nc'));
        };
        if (!interlocked(a, b) || !interlocked(b, a)) {
          report('interlock', {
            id: `viol_interlock_${a.id}_${b.id}`,
            category: 'shock_hazard',
            hazardLevel: 'fire_risk',
            title: '⚠ Contactor Pair Without Electrical Interlock',
            message: `${a.state.tag || a.name} and ${b.state.tag || b.name} share the same motor terminal circuit, but their coils are not cross-interlocked through each other's 21-22 NC contacts. Closing both simultaneously creates a phase-to-phase short.`,
            affectedDeviceId: !interlocked(a, b) ? a.id : b.id,
            recommendation: `Wire ${b.state.tag || 'K2'} 21-22 in series before ${a.state.tag || 'K1'} A1, and ${a.state.tag || 'K1'} 21-22 in series before ${b.state.tag || 'K2'} A1.`
          });
        }
      }
    }
  }

  // 5. RCD protection on sockets and wet areas
  // A 100 / 300 mA RCCB protects against fire, not against shock: only IΔn <= 30 mA counts here
  const hasRcd = devices.some(d => RCD_PROTECTION_TYPES.has(d.type) && !(Number(d.state.sensitivityMa) > 30));
  const hasSockets = devices.some(d => d.type === 'socket_duplex' || d.type === 'socket_schuko');
  const hasWetLoads = devices.some(d => d.type === 'appliance_water_heater' || d.type === 'appliance_ac');
  if ((hasSockets || hasWetLoads) && !hasRcd) {
    report('socket_rcd', {
      id: 'viol_missing_rcd',
      // the cited requirement is about socket-outlets: fixed appliances alone are advice
      severity: hasSockets ? undefined : 'warning',
      category: 'shock_hazard',
      hazardLevel: 'touch_shock',
      title: 'Missing RCD / GFCI Protection for Sockets and Wet Areas',
      message: `Installation contains ${hasSockets ? 'socket-outlets' : 'a water heater or air conditioner'} without a 30mA Residual Current Device (RCD/GFCI). Human ventricular fibrillation can occur at just 50mA.`,
      recommendation: 'Install a 30mA RCD / RCBO upstream of branch circuits feeding receptacles and damp locations to protect against fatal electric shock.'
    });
  }

  // 6. Conduit fill estimate (field wiring per branch conduit — excludes internal panelboard jumpers & flexible plug cords)
  const panelIds = new Set(devices.filter(d => PANEL_DEVICE_TYPES.has(d.type)).map(d => d.id));
  const cordDeviceIds = new Set(devices.filter(d => d.type === 'appliance_tv').map(d => d.id));
  const totalConductors = wires.filter(
    w =>
      !(panelIds.has(w.fromDeviceId) && panelIds.has(w.toDeviceId)) &&
      !cordDeviceIds.has(w.fromDeviceId) &&
      !cordDeviceIds.has(w.toDeviceId)
  ).length;
  const branchConduitCount = Math.max(
    1,
    devices.filter(d => (d.type === 'mcb_1p' || d.type === 'mcb_2p') && d.state.closed && !d.state.tripped).length
  );
  const sampleConduit = CONDUIT_FILL_STANDARDS[1]; // 3/4" (25mm)
  const approxWireArea = wireStandards[0].crossSectionMm2 * 3.5; // with insulation
  const totalWireArea = (totalConductors / branchConduitCount) * approxWireArea;
  const conduitFillPercent = totalWireArea > 0 ? (totalWireArea / sampleConduit.internalAreaMm2) * 100 : 0;

  if (conduitFillPercent > 40.0 && totalConductors >= 3) {
    report('conduit_fill', {
      id: 'viol_conduit_fill',
      category: 'conduit_fill',
      title: pack.conduitFill ? 'Estimated Conduit Fill Above 40%' : 'Estimated Conduit Fill Above the 40% Guide',
      message: `Estimated conduit fill is ${conduitFillPercent.toFixed(1)}% in 3/4" EMT/PVC. ${pack.conduitFill ? 'The limit for 3 or more conductors is 40%.' : '40% is used as a guide for 3 or more conductors.'}`,
      recommendation: 'Upsize to 1" (32mm) conduit or divide runs into separate conduit sleeves to prevent cable overheating.'
    });
  }

  // Check for Open / Floating Neutral Hazard on energized single-phase loads
  for (const dev of devices) {
    const isSinglePhaseLoad =
      dev.type === 'light_bulb' ||
      dev.type === 'appliance_fan' ||
      dev.type === 'appliance_ac' ||
      dev.type === 'appliance_water_heater';
    if (!isSinglePhaseLoad) continue;
    const hotId = dev.type === 'light_bulb' ? 'hot' : 'line';
    const hotPot = solved.nodePotentials[`${dev.id}:${hotId}`];
    const neutPot = solved.nodePotentials[`${dev.id}:neutral`];
    if (hotPot === 'live' && (!neutPot || neutPot === 'none')) {
      report('open_neutral', {
        id: `viol_open_neutral_${dev.id}`,
        category: 'shock_hazard',
        title: `Open / Floating Neutral on ${dev.name}`,
        message: `${dev.name} is energized at ${gridVoltage}V on its Line terminal with an open or missing Neutral return, creating a floating return hazard.`,
        recommendation: 'Verify continuity of the neutral conductor back to the main Neutral Busbar / N-OUT terminal.',
      });
    }
  }

  // Emergency luminaires and exit signs need an unswitched supply
  for (const dev of devices) {
    if (dev.type !== 'emergency_light') continue;
    const sw = findSwitchInFeed(dev, devices, wires);
    if (!sw) continue;
    report('emergency_light', {
      id: `viol_em_switched_${dev.id}`,
      category: 'shock_hazard',
      hazardLevel: 'code_infraction',
      title: 'Emergency Light on a Switched Supply',
      message: `${dev.name || dev.id} is fed through ${sw.name || sw.id}. Switching it off leaves the battery charging path open and the luminaire cannot sense a real outage.`,
      affectedDeviceId: dev.id,
      recommendation: 'Take the emergency luminaire and exit sign supply from an unswitched live conductor on the same circuit as the lighting it covers.'
    });
  }

  // Interrupting rating against the available fault current (only when the short-circuit check is enabled)
  if (faultLevels) {
    for (const chk of checkInterruptingRatings(devices, faultLevels)) {
      if (chk.status === 'ok') continue;
      const dev = devices.find(d => d.id === chk.deviceId);
      const isError = chk.status === 'error';
      report('interrupting_rating', {
        id: `viol_icu_${chk.deviceId}`,
        severity: isError ? undefined : 'warning',
        category: 'interrupting_rating',
        hazardLevel: isError ? 'fire_risk' : 'code_infraction',
        title: isError ? 'Interrupting Rating Below Available Fault Current' : 'Interrupting Rating Close to Available Fault Current',
        message: `${dev?.name || chk.deviceId} is rated ${chk.ratingKa} kA but the available fault current at its input is ${formatKa(chk.ikKa * 1000)} (resistive method${isError ? '' : ', above 80 % of the rating'}).`,
        affectedDeviceId: chk.deviceId,
        recommendation: isError
          ? 'Use a device with a higher interrupting rating, or limit the fault level upstream (a current-limiting device, a longer or smaller conductor).'
          : 'The margin is small: confirm the source level and consider a higher-rated device.'
      });
    }
  }

  return {
    totalConnectedWatts: solved.totalWatts,
    totalCurrentAmps: solved.totalAmps,
    maxBranchVoltageDropPercent: maxBranchVd,
    violations,
    conduitFillPercent,
    isCompliant: violations.filter(v => v.severity === 'error').length === 0,
    activeStandards: standard
  };
}
