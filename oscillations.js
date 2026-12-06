export const initialVoltage = 1;

export function readOscillationCircuit(parts, wires) {
  const types = ['capacitor', 'inductor', 'switch'];
  const grouped = types.map(type => parts.filter(part => part.type === type));
  if (grouped.some(group => group.length > 1) || parts.some(part => !types.includes(part.type))) return { status: 'invalid' };
  if (grouped.some(group => group.length === 0)) return { status: 'missing' };
  const [capacitor, inductor, switchPart] = grouped.map(group => group[0]);
  const capacitance = capacitor.capacitance;
  const inductance = inductor.inductance;
  if (!Number.isFinite(capacitance) || capacitance <= 0 || !Number.isFinite(inductance) || inductance <= 0) return { status: 'invalid' };

  const terminals = parts.flatMap(part => [`${part.id}:a`, `${part.id}:b`]);
  if (new Set(terminals).size !== 6) return { status: 'invalid' };
  const parent = new Map(terminals.map(terminal => [terminal, terminal]));
  const find = terminal => {
    const root = parent.get(terminal);
    if (root !== terminal) parent.set(terminal, find(root));
    return parent.get(terminal);
  };
  for (const wire of wires) {
    if (!parent.has(wire.a) || !parent.has(wire.b)) return { status: 'invalid' };
    const a = find(wire.a);
    const b = find(wire.b);
    if (a !== b) parent.set(a, b);
  }
  const nodes = new Map();
  for (const terminal of terminals) {
    const root = find(terminal);
    nodes.set(root, (nodes.get(root) || 0) + 1);
  }
  if (nodes.size !== 3 || [...nodes.values()].some(count => count !== 2)) return { status: 'invalid' };
  if (parts.some(part => find(`${part.id}:a`) === find(`${part.id}:b`))) return { status: 'invalid' };
  return { status: switchPart.closed ? 'running' : 'open', capacitance, inductance };
}

export function createOscillation(capacitance, inductance) {
  if (!Number.isFinite(capacitance) || capacitance <= 0 || !Number.isFinite(inductance) || inductance <= 0) {
    throw new RangeError('Capacitance and inductance must be positive finite numbers');
  }
  const omega = 1 / Math.sqrt(inductance * capacitance);
  const chargeAmplitude = capacitance * initialVoltage;
  const currentAmplitude = omega * chargeAmplitude;
  const energyMaximum = capacitance * initialVoltage ** 2 / 2;
  return {
    period: 2 * Math.PI / omega,
    chargeAmplitude,
    currentAmplitude,
    energyMaximum,
    at(time) {
      const charge = chargeAmplitude * Math.cos(omega * time);
      const current = -currentAmplitude * Math.sin(omega * time);
      return {
        charge,
        current,
        capacitorEnergy: charge ** 2 / (2 * capacitance),
        inductorEnergy: inductance * current ** 2 / 2,
      };
    },
  };
}
