import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOscillation, initialVoltage, readOscillationCircuit } from '../public/oscillations.js';

const parts = [
  { id: 'c', type: 'capacitor', capacitance: 0.0001 },
  { id: 'l', type: 'inductor', inductance: 0.02 },
  { id: 's', type: 'switch', closed: true },
];
const wires = [
  { a: 'c:a', b: 'l:b' },
  { a: 's:a', b: 'l:a' },
  { a: 'c:b', b: 's:b' },
];
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < Math.max(1e-14, Math.abs(expected) * 1e-10), `${actual} != ${expected}`);

test('complete loop is running or open according to switch', () => {
  assert.deepEqual(readOscillationCircuit(parts, wires), { status: 'running', capacitance: 0.0001, inductance: 0.02 });
  const open = parts.map(p => p.type === 'switch' ? { ...p, closed: false } : p);
  assert.equal(readOscillationCircuit(open, wires).status, 'open');
  assert.equal(readOscillationCircuit(open, wires.slice(1)).status, 'invalid');
});

test('rejects missing, duplicate, bypassed, and invalid components', () => {
  assert.equal(readOscillationCircuit(parts.slice(0, 2), []).status, 'missing');
  assert.equal(readOscillationCircuit([...parts, { ...parts[0], id: 'extra' }], wires).status, 'invalid');
  assert.equal(readOscillationCircuit(parts, [...wires, { a: 'c:a', b: 'c:b' }]).status, 'invalid');
  assert.equal(readOscillationCircuit([{ ...parts[0], capacitance: 0 }, ...parts.slice(1)], wires).status, 'invalid');
});

test('initial and quarter-cycle states conserve energy', () => {
  const model = createOscillation(0.0001, 0.02);
  const initial = model.at(0);
  close(initial.charge, model.chargeAmplitude);
  close(initial.current, 0);
  close(initial.capacitorEnergy, model.energyMaximum);
  const quarter = model.at(model.period / 4);
  close(quarter.charge, 0);
  close(quarter.current, -model.currentAmplitude);
  close(quarter.inductorEnergy, model.energyMaximum);
  for (let i = 0; i <= 20; i++) {
    const state = model.at(model.period * i / 20);
    close(state.capacitorEnergy + state.inductorEnergy, model.energyMaximum);
  }
  assert.equal(initialVoltage, 1);
});

test('C and L change amplitudes and period; energies repeat after half a period', () => {
  const first = createOscillation(0.0001, 0.02);
  const changedC = createOscillation(0.0004, 0.02);
  const changedL = createOscillation(0.0001, 0.08);
  close(changedC.period, first.period * 2);
  close(changedL.period, first.period * 2);
  close(changedC.chargeAmplitude, first.chargeAmplitude * 4);
  close(changedL.currentAmplitude, first.currentAmplitude / 2);
  const a = first.at(first.period * 0.13);
  const b = first.at(first.period * 0.63);
  close(a.capacitorEnergy, b.capacitorEnergy);
  close(a.inductorEnergy, b.inductorEnergy);
  assert.throws(() => createOscillation(0, 1), RangeError);
});
