const DIODE_THRESHOLD = 0.7;
const DIODE_FORWARD_CONDUCTANCE = 100;
const DIODE_REVERSE_CONDUCTANCE = 1e-9;

export function solveCircuit(parts, wires) {
  return solveWithDiodes(parts, wires, parts.filter(p => p.type === 'diode'), new Map(), 0);
}

function solveWithDiodes(parts, wires, diodes, diodeStates, iteration) {
  const keys = parts.flatMap(p => [`${p.id}:a`, `${p.id}:b`]);
  const parent = new Map(keys.map(k => [k, k]));
  const find = k => {
    const p = parent.get(k);
    if (p !== k) parent.set(k, find(p));
    return parent.get(k);
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent.set(a, b);
  };
  for (const w of wires) if (parent.has(w.a) && parent.has(w.b)) union(w.a, w.b);
  const node = (p, side) => find(`${p.id}:${side}`);
  const nodes = [...new Set(keys.map(find))];
  const shortParent = new Map(nodes.map(n => [n, n]));
  const shortFind = n => {
    const p = shortParent.get(n);
    if (p !== n) shortParent.set(n, shortFind(p));
    return shortParent.get(n);
  };
  for (const p of parts) if (p.type === 'ammeter' || (p.type === 'switch' && p.closed)) shortParent.set(shortFind(node(p, 'a')), shortFind(node(p, 'b')));
  if (parts.some(p => p.type === 'source' && shortFind(node(p, 'a')) === shortFind(node(p, 'b')))) return { readings: new Map(), status: 'short' };

  const connected = p => p.type !== 'voltmeter' && !(p.type === 'switch' && !p.closed);
  const adj = new Map(nodes.map(n => [n, []]));
  for (const p of parts.filter(connected)) {
    const a = node(p, 'a'), b = node(p, 'b');
    adj.get(a).push(b);
    adj.get(b).push(a);
  }
  const island = new Map();
  for (const n of nodes) {
    if (island.has(n)) continue;
    const stack = [n];
    while (stack.length) {
      const x = stack.pop();
      if (island.has(x)) continue;
      island.set(x, n);
      stack.push(...adj.get(x));
    }
  }
  const variables = nodes.filter(n => island.get(n) !== n);
  const ideals = parts.filter(p => p.type === 'source' || p.type === 'ammeter' || (p.type === 'switch' && p.closed));
  const count = variables.length + ideals.length;
  const matrix = Array.from({ length: count }, () => Array(count + 1).fill(0));
  const index = n => variables.indexOf(n);
  for (const p of parts.filter(p => ['resistor', 'lamp', 'rheostat'].includes(p.type))) {
    const a = index(node(p, 'a')), b = index(node(p, 'b')), g = 1 / p.resistance;
    if (a >= 0) matrix[a][a] += g;
    if (b >= 0) matrix[b][b] += g;
    if (a >= 0 && b >= 0) {
      matrix[a][b] -= g;
      matrix[b][a] -= g;
    }
  }
  for (const p of diodes) {
    const a = index(node(p, 'a')), b = index(node(p, 'b'));
    const on = diodeStates.get(p.id) || false;
    const g = on ? DIODE_FORWARD_CONDUCTANCE : DIODE_REVERSE_CONDUCTANCE;
    const offset = on ? (DIODE_FORWARD_CONDUCTANCE - DIODE_REVERSE_CONDUCTANCE) * DIODE_THRESHOLD : 0;
    if (a >= 0) { matrix[a][a] += g; matrix[a][count] += offset; }
    if (b >= 0) { matrix[b][b] += g; matrix[b][count] -= offset; }
    if (a >= 0 && b >= 0) { matrix[a][b] -= g; matrix[b][a] -= g; }
  }
  ideals.forEach((p, j) => {
    const a = index(node(p, 'a')), b = index(node(p, 'b')), k = variables.length + j;
    if (a >= 0) {
      matrix[a][k]++;
      matrix[k][a]++;
    }
    if (b >= 0) {
      matrix[b][k]--;
      matrix[k][b]--;
    }
    matrix[k][count] = p.type === 'source' ? 12 : 0;
  });
  let row = 0;
  const pivots = [];
  for (let col = 0; col < count; col++) {
    let pivot = row;
    for (let r = row + 1; r < count; r++) {
      if (Math.abs(matrix[r][col]) > Math.abs(matrix[pivot][col])) pivot = r;
    }
    if (row === count || Math.abs(matrix[pivot][col]) < 1e-10) continue;
    [matrix[row], matrix[pivot]] = [matrix[pivot], matrix[row]];
    const divisor = matrix[row][col];
    for (let c = col; c <= count; c++) matrix[row][c] /= divisor;
    for (let r = 0; r < count; r++) {
      if (r === row) continue;
      const factor = matrix[r][col];
      for (let c = col; c <= count; c++) matrix[r][c] -= factor * matrix[row][c];
    }
    pivots.push(col);
    row++;
  }
  if (matrix.some(r => r.slice(0, count).every(v => Math.abs(v) < 1e-10) && Math.abs(r[count]) >= 1e-10)) {
    return { readings: new Map(), status: 'conflict' };
  }
  const solution = Array(count).fill(0);
  pivots.forEach((col, r) => { solution[col] = matrix[r][count]; });
  const free = Array.from({ length: count }, (_, col) => col).filter(col => !pivots.includes(col));
  const unique = col => {
    const r = pivots.indexOf(col);
    return r !== -1 && free.every(f => Math.abs(matrix[r][f]) < 1e-10);
  };
  const voltage = n => index(n) < 0 ? 0 : solution[index(n)];
  const nextStates = diodes.length ? new Map(diodeStates) : diodeStates;
  let changed = false;
  for (const p of diodes) {
    const v = voltage(node(p, 'a')) - voltage(node(p, 'b'));
    const on = v > DIODE_THRESHOLD;
    if (on !== (diodeStates.get(p.id) || false)) changed = true;
    nextStates.set(p.id, on);
  }
  if (changed) {
    if (iteration >= 100) return { readings: new Map(), status: 'nonconvergent' };
    return solveWithDiodes(parts, wires, diodes, nextStates, iteration + 1);
  }
  const readings = new Map();
  for (const p of parts) {
    if (p.type === 'ammeter') {
      const col = variables.length + ideals.indexOf(p);
      readings.set(p.id, unique(col) ? solution[col] : null);
    }
    if (p.type === 'voltmeter') readings.set(p.id, island.get(node(p, 'a')) === island.get(node(p, 'b')) ? voltage(node(p, 'a')) - voltage(node(p, 'b')) : null);
    if (p.type === 'lamp') readings.set(p.id, (voltage(node(p, 'a')) - voltage(node(p, 'b'))) / p.resistance);
    if (p.type === 'diode') {
      const v = voltage(node(p, 'a')) - voltage(node(p, 'b'));
      readings.set(p.id, diodeStates.get(p.id) ? DIODE_FORWARD_CONDUCTANCE * (v - DIODE_THRESHOLD) + DIODE_THRESHOLD * DIODE_REVERSE_CONDUCTANCE : DIODE_REVERSE_CONDUCTANCE * v);
    }
  }
  return { readings, status: 'ok' };
}
