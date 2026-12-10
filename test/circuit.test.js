import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveCircuit } from '../public/circuit.js';

const wire = (a, b) => ({ a, b });
const source = { id: 's', type: 'source' };
const meter = { id: 'a', type: 'ammeter' };
const r = (id, resistance) => ({ id, type: 'resistor', resistance });
const close = (actual, expected) => assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('4 ohms: 3 A and 12 V', () => {
  const parts = [source, meter, r('r', 4), { id: 'v', type: 'voltmeter' }];
  const wires = [wire('s:a', 'a:a'), wire('a:b', 'r:a'), wire('r:b', 's:b'), wire('v:a', 'r:a'), wire('v:b', 'r:b')];
  const result = solveCircuit(parts, wires); assert.equal(result.status, 'ok'); close(result.readings.get('a'), 3); close(result.readings.get('v'), 12);
});
test('series and parallel resistors', () => {
  const parts = [source, meter, r('r1', 4), r('r2', 8)];
  const common = [wire('s:a', 'a:a'), wire('a:b', 'r1:a'), wire('r2:b', 's:b')];
  close(solveCircuit(parts, [...common, wire('r1:b', 'r2:a')]).readings.get('a'), 1);
  close(solveCircuit(parts, [...common, wire('r1:a', 'r2:a'), wire('r1:b', 'r2:b')]).readings.get('a'), 4.5);
});
test('open switch, short circuit and floating voltmeter', () => {
  const parts = [source, meter, r('r', 4), { id: 'k', type: 'switch', closed: false }, { id: 'v', type: 'voltmeter' }];
  const wires = [wire('s:a', 'a:a'), wire('a:b', 'r:a'), wire('r:b', 'k:a'), wire('k:b', 's:b')];
  const result = solveCircuit(parts, wires); close(result.readings.get('a'), 0); assert.equal(result.readings.get('v'), null);
  assert.equal(solveCircuit([source, meter], [wire('s:a', 'a:a'), wire('a:b', 's:b')]).status, 'short');
});
test('meter polarity and lamp current', () => {
  const parts = [source, { id: 'l', type: 'lamp', resistance: 4 }, { id: 'v', type: 'voltmeter' }];
  const wires = [wire('s:a', 'l:b'), wire('s:b', 'l:a'), wire('v:a', 'l:a'), wire('v:b', 'l:b')];
  const result = solveCircuit(parts, wires); close(result.readings.get('l'), -3); close(result.readings.get('v'), -12);
});
test('opposing ideal sources report a conflict', () => {
  const result = solveCircuit([source, { id: 's2', type: 'source' }], [wire('s:a', 's2:b'), wire('s:b', 's2:a')]);
  assert.equal(result.status, 'conflict');
  assert.equal(result.readings.size, 0);
});
test('parallel ammeters have indeterminate currents but series meter remains defined', () => {
  const parts = [source, meter, { id: 'a2', type: 'ammeter' }, { id: 'total', type: 'ammeter' }, r('r', 4)];
  const wires = [wire('s:a', 'total:a'), wire('total:b', 'a:a'), wire('a:a', 'a2:a'), wire('a:b', 'a2:b'), wire('a:b', 'r:a'), wire('r:b', 's:b')];
  const result = solveCircuit(parts, wires);
  assert.equal(result.status, 'ok');
  assert.equal(result.readings.get('a'), null);
  assert.equal(result.readings.get('a2'), null);
  close(result.readings.get('total'), 3);
});
test('diode forward and reverse currents', () => {
  const parts = [source, r('r', 4), { id: 'd', type: 'diode' }];
  const common = [wire('s:a', 'r:a'), wire('r:b', 'd:a'), wire('d:b', 's:b')];
  const forward = solveCircuit(parts, common);
  assert.equal(forward.status, 'ok');
  close(forward.readings.get('d'), (12 - 0.7 + 0.7e-11) / 4.01);
  const reverse = solveCircuit(parts, [wire('s:a', 'r:a'), wire('r:b', 'd:b'), wire('d:a', 's:b')]);
  assert.equal(reverse.status, 'ok');
  assert.ok(reverse.readings.get('d') < 0 && Math.abs(reverse.readings.get('d')) < 2e-8);
});
test('two forward series diodes share current', () => {
  const parts = [source, r('r', 4), { id: 'd1', type: 'diode' }, { id: 'd2', type: 'diode' }];
  const wires = [wire('s:a', 'r:a'), wire('r:b', 'd1:a'), wire('d1:b', 'd2:a'), wire('d2:b', 's:b')];
  const result = solveCircuit(parts, wires);
  assert.equal(result.status, 'ok');
  close(result.readings.get('d1'), (12 - 1.4 + 1.4e-11) / 4.02);
  close(result.readings.get('d1'), result.readings.get('d2'));
});
test('opposed diode leakage does not affect a parallel resistive branch', () => {
  const parts = [source, meter, r('load', 4), r('branch', 8), { id: 'd', type: 'diode' }];
  const wires = [wire('s:a', 'a:a'), wire('a:b', 'load:a'), wire('load:b', 's:b'), wire('a:b', 'branch:a'), wire('branch:b', 'd:b'), wire('d:a', 's:b')];
  const result = solveCircuit(parts, wires);
  assert.equal(result.status, 'ok');
  assert.ok(result.readings.get('d') < 0 && Math.abs(result.readings.get('d')) < 2e-8);
  close(result.readings.get('a'), 3 + 12e-9 / (1 + 8e-9));
});
