import assert from 'node:assert/strict';
import { dev, wire } from './helpers.mjs';
import { LAB_LESSONS } from '../src/data/labTemplates.ts';
import { solveCircuit } from '../src/core/circuitSolver.ts';
import { analyzeCodeCompliance } from '../src/core/codeCompliance.ts';
import { STANDARDS, SOURCES, checklist, citeLabel } from '../src/data/standards/index.ts';
import { REFERENCE_SECTIONS, referenceEntries, searchReference, packSources } from '../src/data/standards/reference.ts';
import { getWireStandards, getDefaultWireGauge } from '../src/data/standardsData.ts';

const clone = (x) => JSON.parse(JSON.stringify(x));
const packs = Object.values(STANDARDS);

console.log('--- Every cited item says how it is backed ---');
{
  const ruleIds = Object.keys(STANDARDS.PEC.rules).sort();
  for (const pack of packs) {
    assert.deepEqual(Object.keys(pack.rules).sort(), ruleIds, `${pack.id}: same rule set as the others`);
    for (const entry of referenceEntries(pack)) {
      const c = entry.cite;
      for (const id of c.sources) assert.ok(SOURCES[id], `${pack.id} ${entry.key}: unknown source ${id}`);
      if (c.status === 'official' || c.status === 'secondary') assert.ok(c.sources.length > 0, `${pack.id} ${entry.key}: a "${c.status}" item names a source`);
      if (c.clauseStatus === 'official' || c.clauseStatus === 'secondary') assert.ok(c.clause, `${pack.id} ${entry.key}: a backed clause status needs a clause`);
      if (c.clauseStatus === 'unverified' && c.status !== 'advice') assert.match(citeLabel(pack, c), /to be verified/, `${pack.id} ${entry.key}: an unconfirmed clause says so`);
    }
    for (const id of packSources(pack)) assert.match(SOURCES[id].url, /^https:\/\//);
    for (const s of REFERENCE_SECTIONS.filter((x) => x.id !== 'sources')) assert.ok(referenceEntries(pack).some((e) => e.section === s.id), `${pack.id}: ${s.id} has content`);
    assert.ok(checklist(pack).every((i) => i.cite.status !== 'advice'), 'engineering advice is not on the checklist');
    assert.deepEqual(pack.breakerSizes, [...pack.breakerSizes].sort((a, b) => a - b));
    assert.equal(getWireStandards(pack.id), pack.wires);
    for (const type of ['lighting', 'socket', 'appliance', 'feeder']) assert.ok(pack.wires.some((w) => w.name === getDefaultWireGauge(pack.id, type)), `${pack.id}: default ${type} gauge exists`);
    for (const w of pack.wires) {
      assert.ok(pack.breakerSizes.includes(w.maxBreakerAmps), `${w.name}: the largest breaker is a listed rating`);
    }
  }
  // IEC: In <= Iz
  for (const w of STANDARDS.IEC.wires) assert.ok(w.maxBreakerAmps <= w.ampacityCopper75C, `${w.name}: breaker within ampacity`);
  const limit = (pack, name) => STANDARDS[pack].wires.find((w) => w.name === name).maxBreakerAmps;
  assert.equal(limit('PEC', '4 AWG (22 mm²)'), 70);
  assert.equal(limit('IEC', '10.0 mm²'), 50);
  assert.equal(limit('IEC', '16.0 mm²'), 63);
  console.log('✓ sources, clause labels, sections and breaker limits');
}

const solvedWith = (extra = {}) => ({ wireVoltageDropPercents: {}, nodePotentials: {}, sparks: [], totalWatts: 0, totalAmps: 0, ...extra });
const find = (devices, wires, standard, solved = solvedWith()) => analyzeCodeCompliance(devices, wires, solved, standard, 230).violations;
const only = (list, prefix) => list.filter((v) => v.id.startsWith(prefix));

console.log('\n--- Voltage drop is advice, never mandatory ---');
{
  const devices = [dev('mcb_1p', 'q'), dev('light_bulb', 'lamp')];
  const wires = [wire('w', 'q', 'out', 'lamp', 'hot')];
  const severity = (standard, percent) => only(find(devices, wires, standard, solvedWith({ wireVoltageDropPercents: { w: percent } })), 'viol_vd_')[0]?.severity;
  assert.equal(severity('PEC', 2.9), undefined);
  assert.equal(severity('PEC', 4), 'warning');
  assert.equal(severity('PEC', 9), 'warning');
  assert.equal(severity('IEC', 4), 'info');
  assert.equal(severity('IEC', 9), 'warning');
  console.log('✓ PEC warning above 3%; IEC information above 3%, warning above 5%');
}

console.log('\n--- RCD protection ---');
{
  const rcd = (devices, standard) => only(find(devices, [], standard), 'viol_missing_rcd')[0]?.severity;
  const socket = [dev('socket_schuko', 's')];
  const heater = [dev('appliance_water_heater', 'h')];
  assert.equal(rcd(socket, 'IEC'), 'error', 'IEC: sockets without 30 mA protection is mandatory');
  assert.equal(rcd(heater, 'IEC'), 'warning', 'IEC: a fixed appliance alone is advice');
  assert.equal(rcd(socket, 'PEC'), 'warning');
  assert.equal(rcd([...socket, dev('rcd_2p', 'r', { sensitivityMa: 30 })], 'IEC'), undefined);
  console.log('✓ mandatory only where the standard requires it');
}

console.log('\n--- Fuse in the neutral ---');
{
  const fuse = dev('fuse_holder_1p', 'nf');
  const solved = solvedWith({ nodePotentials: { 'nf:in_l': 'neutral' } });
  const severity = (devices, wires, standard) => only(find(devices, wires, standard, solved), 'viol_neutral_fuse_')[0].severity;
  assert.equal(severity([fuse], [], 'IEC'), 'error');
  assert.equal(severity([fuse], [], 'PEC'), 'warning');
  const rcd = dev('rcd_2p', 'r', { sensitivityMa: 30 });
  assert.equal(severity([fuse, rcd], [wire('a', 'r', 'out_n', 'nf', 'in_l')], 'IEC'), 'warning', 'an RCD on the supply side relaxes it');
  assert.equal(severity([fuse, rcd], [wire('a', 'r', 'in_n', 'nf', 'in_l')], 'IEC'), 'error', 'sharing the RCD supply terminal is not protection');
  assert.equal(severity([fuse, rcd], [wire('a', 'nf', 'out_l', 'r', 'in_n')], 'IEC'), 'error', 'an RCD on the load side does not count');
  console.log('✓ IEC mandatory unless an RCD is on the supply side');
}

console.log('\n--- Earth electrodes ---');
{
  const pit = (id, ohms) => dev('ground_pit', id, { earthResistanceOhms: ohms });
  const severities = (devices, standard) => only(find(devices, [], standard), 'viol_high_earth_resistance_').map((v) => v.severity);
  assert.deepEqual(severities([pit('a', 40)], 'PEC'), ['error']);
  assert.deepEqual(severities([pit('a', 40), pit('b', 12)], 'PEC'), ['info']);
  assert.deepEqual(severities([pit('a', 25)], 'PEC'), []);
  assert.deepEqual(severities([pit('a', 40)], 'IEC'), ['info']);
  console.log('✓ PEC single electrode above 25 Ω is mandatory; otherwise information');
}

console.log('\n--- Findings from every lab carry their rule and backing ---');
{
  let count = 0;
  for (const lab of LAB_LESSONS) {
    for (const standard of ['PEC', 'IEC']) {
      const p = clone(lab.project);
      const solved = solveCircuit(clone(p.devices), p.wires, standard, p.gridVoltage);
      for (const v of analyzeCodeCompliance(p.devices, p.wires, solved, standard, p.gridVoltage).violations) {
        const rule = STANDARDS[standard].rules[v.ruleId];
        assert.ok(rule, `${lab.id}: ${v.id} names a rule`);
        assert.equal(v.articleRef, citeLabel(STANDARDS[standard], rule.cite));
        assert.equal(v.status, rule.cite.status);
        if (rule.severity !== 'error') assert.ok(v.severity !== 'error', `${lab.id}: ${v.id} may not be raised above its rule`);
        count += 1;
      }
    }
  }
  assert.ok(count > 50, `labs produce findings (${count})`);
  console.log(`✓ ${count} findings across ${LAB_LESSONS.length} labs in both standards`);
}

console.log('\n--- Reference search ---');
{
  const keys = (pack, q) => searchReference(STANDARDS[pack], q).map((e) => e.key);
  assert.ok(keys('IEC', 'rcd 30').includes('rule-socket_rcd'));
  assert.ok(keys('PEC', '14 awg').includes('ampacity'));
  assert.ok(keys('PEC', '2.50.3.7').includes('rule-earth_resistance'), 'a clause number finds its rule');
  assert.ok(keys('PEC', 'voltage').every((k) => !k.startsWith('confirm-')), 'the confirm list is not repeated in results');
  assert.deepEqual(keys('PEC', '   '), []);
  assert.deepEqual(keys('PEC', 'zzzz'), []);
  console.log('✓ search by words, sizes and clauses');
}

console.log('\nTURN 4 STANDARDS TESTS PASSED');
