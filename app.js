import { solveCircuit } from './circuit.js';
import { readOscillationCircuit } from './oscillations.js';
import { createOscillationView } from './oscillation-charts.js';

const specs = {
  source: { name: 'Источник 12 В', symbol: '<path d="M2 12h11m0-7v14m6-11v8m0-4h11"/>', polar: true },
  resistor: { name: 'Резистор', symbol: '<path d="M2 12h5m18 0h5"/><rect x="7" y="7" width="18" height="10" rx="1"/>' },
  lamp: { name: 'Лампа', resistance: 6, symbol: '<circle cx="16" cy="12" r="8"/><path class="lamp-rays" d="m11 7 10 10M21 7 11 17M2 12h6m16 0h6"/>' },
  diode: { name: 'Диод', unit: 'А', polar: true, terminalNames: { a: 'анод', b: 'катод' },
    symbol: '<path d="M2 12h9m10 0h9M11 6l10 6-10 6ZM21 6v12"/>' },
  ammeter: { name: 'Амперметр', unit: 'А', polar: true, symbol: '<circle cx="16" cy="12" r="8"/><path d="M12.5 16 16 8l3.5 8m-5.8-2.8h4.6M2 12h6m16 0h6"/>' },
  voltmeter: { name: 'Вольтметр', unit: 'В', polar: true, symbol: '<circle cx="16" cy="12" r="8"/><path d="m12.5 8 3.5 8 3.5-8M2 12h6m16 0h6"/>' },
  switch: { name: 'Ключ', symbol: '<path d="M2 12h7m14 0h7M9 12l13-7"/><circle cx="9" cy="12" r="1.3"/><circle cx="23" cy="12" r="1.3"/>' },
  rheostat: { name: 'Реостат', resistance: 6, symbol: '<path d="M2 12h5m18 0h5M9 21 23 3m-6 1 6-1-1 6"/><rect x="7" y="7" width="18" height="10" rx="1"/>' },
  capacitor: { name: 'Конденсатор', parameter: 'capacitance', quantity: 'Ёмкость', parameterUnit: 'Ф', initial: .25,
    symbol: '<path d="M2 12h11m0-7v14m6-14v14m0-7h11"/>' },
  inductor: { name: 'Катушка', parameter: 'inductance', quantity: 'Индуктивность', parameterUnit: 'Гн', initial: 1,
    symbol: '<path d="M2 12h4a2.5 4 0 0 1 5 0 2.5 4 0 0 1 5 0 2.5 4 0 0 1 5 0 2.5 4 0 0 1 5 0h4"/>' },
};
const closedSwitch = '<path d="M2 12h28"/><circle cx="9" cy="12" r="1.3"/><circle cx="23" cy="12" r="1.3"/>';
const resistors = [1, 2, 4, 8, 10];
const terminalDistance = 72;
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const get = id => document.getElementById(id);
const palette = get('palette');
const board = get('board');
const boardExtent = get('board-extent');
const scroller = get('board-scroll');
const partLayer = get('parts');
const wireLayer = get('wires');
const inspector = get('inspector');
const circuitStatus = get('circuit-status');
const wireHint = get('wire-hint');
const wireInstructions = wireHint.textContent;
const disconnectWire = get('disconnect-wire');
const themeToggle = get('theme-toggle');
const zoomOut = get('zoom-out');
const zoomIn = get('zoom-in');
const zoomLevel = get('zoom-level');
const compactLayout = matchMedia('(max-width: 760px)');
const topicPicker = document.querySelector('.topic-picker');
const topicMenu = topicPicker.querySelector('.topic-menu');
const topicTitle = get('topic-title');
const acTopic = new URLSearchParams(location.search).get('topic') === 'ac';
const oscillationLab = get('oscillation-lab');
const renderOscillation = acTopic ? createOscillationView(oscillationLab) : null;

if (acTopic) {
  document.body.dataset.topic = 'ac';
  document.title = 'Виртуальная лаборатория · Переменный ток';
  topicTitle.textContent = 'Переменный ток';
  get('topic-subject').textContent = 'Электромагнитные колебания';
  get('dc-topic-link').removeAttribute('aria-current');
  get('ac-topic-link').setAttribute('aria-current', 'page');
  oscillationLab.hidden = false;
}

function positionTopicMenu() {
  if (!topicPicker.open) return;
  const titleStart = topicTitle.getClientRects()[0];
  const title = topicTitle.getBoundingClientRect();
  const picker = topicPicker.getBoundingClientRect();
  const rightLimit = document.documentElement.clientWidth - topicMenu.offsetWidth - 16;
  topicMenu.style.left = `${Math.max(0, Math.min(titleStart.left, rightLimit) - picker.left)}px`;
  topicMenu.style.top = `${title.bottom - picker.top + 8}px`;
}

topicPicker.addEventListener('toggle', positionTopicMenu);
window.addEventListener('resize', positionTopicMenu);

topicPicker.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (!link) return;
  topicPicker.open = false;
  if (link.hasAttribute('aria-current')) {
    event.preventDefault();
    topicPicker.querySelector('summary').focus();
  }
});

let savedTheme;
try {
  savedTheme = localStorage.getItem('circuit-theme');
} catch {
  // The theme can still be changed for the current page.
}
setTheme(savedTheme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
themeToggle.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(theme);
  try {
    localStorage.setItem('circuit-theme', theme);
  } catch {
    // The active theme is already applied.
  }
});

let parts = [];
let wires = [];
let serial = 0;
let selection = null;
let pendingTerminal = null;
let previewPoint = null;
let drag = null;
let suppressClick = false;
let compactPartClick;
let dragGhost = null;
let scale = 1;
let fitScale = 1;
let followFit = true;

function renderScale() {
  board.style.transform = `scale(${scale})`;
  boardExtent.style.width = `${board.clientWidth * scale}px`;
  boardExtent.style.height = `${board.clientHeight * scale}px`;
  zoomLevel.value = `${Math.round(scale * 100)}%`;
  zoomOut.disabled = scale <= Math.min(.25, fitScale);
  zoomIn.disabled = scale >= 2.5;
}

function resizeBoard() {
  let width = Math.max(680, scroller.offsetWidth);
  let height = Math.max(448, scroller.clientHeight);
  for (const part of parts) {
    width = Math.max(width, Math.ceil(part.x + 84));
    height = Math.max(height, Math.ceil(part.y + 47));
  }
  const resized = board.clientWidth !== width || board.clientHeight !== height;
  board.style.width = `${width}px`;
  board.style.height = `${height}px`;
  const viewHeight = compactLayout.matches
    ? parseFloat(getComputedStyle(scroller).maxHeight) - scroller.clientTop
    : scroller.clientHeight;
  fitScale = Math.min(1, Math.max(1, scroller.clientWidth) / width, Math.max(1, viewHeight) / height);
  if (followFit) scale = fitScale;
  renderScale();
  if (resized) renderWires();
}

function stepScale(factor) {
  const centerX = (scroller.scrollLeft + Math.min(scroller.clientWidth, board.clientWidth * scale) / 2) / scale;
  const centerY = (scroller.scrollTop + Math.min(scroller.clientHeight, board.clientHeight * scale) / 2) / scale;
  followFit = false;
  scale = Math.max(Math.min(.25, fitScale), Math.min(2.5, scale * factor));
  renderScale();
  scroller.scrollTo(centerX * scale - scroller.clientWidth / 2, centerY * scale - scroller.clientHeight / 2);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute('aria-pressed', theme === 'dark');
  themeToggle.title = theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему';
}

function icon(symbol, className) {
  return `<svg class="${className}" viewBox="0 0 32 24" fill="none" stroke="currentColor"
    stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${symbol}</svg>`;
}

function schematicIcon(part) {
  const symbol = part.closed ? closedSwitch : specs[part.type].symbol;
  return `<svg class="part-svg" viewBox="0 0 72 32" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M0 16h22m28 0h22"/><g transform="translate(20 4)">${symbol}</g>
  </svg>`;
}

function paletteButton(type, resistance) {
  const { name, symbol } = specs[type];
  if (resistance) {
    return `<button type="button" class="palette-button" data-add="resistor" data-resistance="${resistance}"
      aria-label="Резистор ${resistance} Ом" title="${resistance} Ом">${resistance}</button>`;
  }
  const label = type === 'source'
    ? `<span class="desktop-label">${name}</span><span class="mobile-label">12 В</span>`
    : name;
  return `<button type="button" class="palette-button" data-add="${type}" aria-label="${name}">${icon(symbol, 'palette-svg')}${label}</button>`;
}

palette.innerHTML = acTopic ? ['capacitor', 'inductor', 'switch'].map(type => paletteButton(type)).join('') : paletteButton('source') + `
  <fieldset class="resistor-group">
    <legend>${icon(specs.resistor.symbol, 'palette-svg')} Резисторы, Ом</legend>
    <div class="resistor-options">${resistors.map(value => paletteButton('resistor', value)).join('')}</div>
  </fieldset>` + ['lamp', 'diode', 'ammeter', 'voltmeter', 'switch', 'rheostat'].map(type => paletteButton(type)).join('');

function partName(part) {
  return part.type === 'resistor' ? `Резистор ${part.resistance} Ом` : specs[part.type].name;
}

function makePart(type, x, y, resistance = specs[type].resistance) {
  const part = { id: `p${++serial}`, type, x, y, resistance, closed: false, flipped: false };
  const { parameter, initial } = specs[type];
  if (parameter) part[parameter] = initial;
  return part;
}

function makeWire(a, b) {
  return { id: `w${++serial}`, a, b };
}

function loadExample() {
  const offset = Math.max(0, (scroller.offsetWidth - 680) / 2);
  if (acTopic) {
    const capacitor = makePart('capacitor', 250 + offset, 103);
    const key = makePart('switch', 506 + offset, 103);
    const inductor = makePart('inductor', 378 + offset, 312);
    parts = [capacitor, inductor, key];
    wires = [
      makeWire(capacitor.id + ':b', key.id + ':a'),
      makeWire(key.id + ':b', inductor.id + ':b'),
      makeWire(inductor.id + ':a', capacitor.id + ':a'),
    ];
    resetView();
    return;
  }
  const battery = makePart('source', 348 + offset, 103);
  const ammeter = makePart('ammeter', 205 + offset, 251);
  const resistor = makePart('resistor', 475 + offset, 251, 4);
  const key = makePart('switch', 540 + offset, 103);
  const voltmeter = makePart('voltmeter', 475 + offset, 400);
  key.closed = true;
  parts = [battery, ammeter, resistor, key, voltmeter];
  wires = [
    makeWire(battery.id + ':a', ammeter.id + ':a'),
    makeWire(ammeter.id + ':b', resistor.id + ':a'),
    makeWire(resistor.id + ':b', key.id + ':b'),
    makeWire(key.id + ':a', battery.id + ':b'),
    makeWire(resistor.id + ':a', voltmeter.id + ':a'),
    makeWire(resistor.id + ':b', voltmeter.id + ':b'),
  ];
  resetView();
}

function resetView() {
  selection = null;
  pendingTerminal = null;
  previewPoint = null;
  resizeBoard();
  scroller.scrollTo(0, 0);
  render();
}

function partAt(id) {
  return parts.find(part => part.id === id);
}

function terminalName(terminal) {
  const [id, side] = terminal.split(':');
  const part = partAt(id);
  const { polar, terminalNames } = specs[part.type];
  const qualifier = terminalNames?.[side] ?? (polar
    ? (side === 'a' ? 'плюс' : 'минус')
    : (side === 'a' ? 'левая' : 'правая'));
  return `${partName(part)}, клемма ${qualifier}`;
}

function partMarkup(part) {
  const { polar, terminalNames } = specs[part.type];
  const hint = part.type === 'switch' ? 'Двойной щелчок переключает ключ'
    : polar ? 'Двойной щелчок переворачивает клеммы' : '';
  const terminal = side => {
    const key = `${part.id}:${side}`;
    const sign = terminalNames ? (side === 'a' ? 'А' : 'К') : (side === 'a' ? '+' : '−');
    return `<button type="button" class="terminal terminal-${side}" data-terminal="${key}"
      aria-label="${terminalName(key)}" aria-pressed="false">${polar
        ? `<span class="terminal-sign" aria-hidden="true">${sign}</span>`
        : ''}</button>`;
  };
  return `<div class="part" data-part="${part.id}" data-type="${part.type}" data-flipped="${part.flipped}"
    style="left:${part.x}px;top:${part.y}px">
    <button class="part-body" type="button" data-part-body aria-label="${partName(part)}" aria-pressed="false" title="${hint || partName(part)}">
      <span class="part-icon">${schematicIcon(part)}</span>
      <span class="part-value"></span>
    </button>
    ${terminal('a')}${terminal('b')}
  </div>`;
}

function locateTerminal(terminal) {
  const [id, side] = terminal.split(':');
  const part = partAt(id);
  const direction = (side === 'a') !== part.flipped ? -1 : 1;
  return { x: part.x + direction * terminalDistance, y: part.y, direction };
}

function wirePath(a, b) {
  let elbow;
  if (a.direction === b.direction) {
    elbow = a.direction === -1 ? Math.min(a.x, b.x) - 24 : Math.max(a.x, b.x) + 24;
    elbow = Math.max(4, Math.min(board.clientWidth - 4, elbow));
  } else if ((b.x - a.x) * a.direction >= 0) {
    elbow = (a.x + b.x) / 2;
  } else {
    const from = Math.max(4, Math.min(board.clientWidth - 4, a.x + 18 * a.direction));
    const to = Math.max(4, Math.min(board.clientWidth - 4, b.x + 18 * b.direction));
    const lowerY = Math.max(a.y, b.y) + 48;
    const middleY = Math.abs(b.y - a.y) > 24 ? (a.y + b.y) / 2
      : (lowerY < board.clientHeight ? lowerY : Math.min(a.y, b.y) - 48);
    return `M ${a.x} ${a.y} H ${from} V ${middleY} H ${to} V ${b.y} H ${b.x}`;
  }
  return `M ${a.x} ${a.y} H ${elbow} V ${b.y} H ${b.x}`;
}

function renderWires() {
  wireLayer.innerHTML = wires.map(wire => {
    const path = wirePath(locateTerminal(wire.a), locateTerminal(wire.b));
    return `<g class="wire" role="button" tabindex="0" data-wire="${wire.id}"
      aria-label="Провод: ${terminalName(wire.a)} — ${terminalName(wire.b)}"
      aria-pressed="${selection?.id === wire.id}">
      <path class="wire-line" d="${path}"/><path class="wire-hit" d="${path}"/>
    </g>`;
  }).join('') + '<path class="wire-preview" aria-hidden="true"/>';
  renderPreview();
}

function renderPreview() {
  const preview = wireLayer.querySelector('.wire-preview');
  if (pendingTerminal && previewPoint) {
    const start = locateTerminal(pendingTerminal);
    preview.setAttribute('d', wirePath(start, { ...previewPoint, direction: -start.direction }));
  } else {
    preview.removeAttribute('d');
  }
}

function displayReading(reading, unit) {
  if (!Number.isFinite(reading)) return '—';
  return `${number.format(Math.abs(reading) < .0005 ? 0 : reading)} ${unit}`;
}

function updateReadings(preview = false) {
  const result = acTopic ? readOscillationCircuit(parts, wires) : solveCircuit(parts, wires);
  let status;
  if (acTopic) {
    status = {
      missing: 'Добавьте конденсатор, катушку и ключ',
      invalid: 'Соедините элементы в один контур',
      open: 'Ключ разомкнут',
      running: 'Колебания рассчитаны',
    }[result.status];
    circuitStatus.dataset.state = result.status === 'running' ? 'running' : 'idle';
    const topology = parts.map(part => part.id).join(',') + '|' + wires.map(wire => wire.id).join(',');
    renderOscillation(result, topology, preview);
  } else {
    const hasSource = parts.some(part => part.type === 'source');
    const errors = {
      short: 'Короткое замыкание',
      conflict: 'Источники подключены несовместимо',
      nonconvergent: 'Не удалось рассчитать цепь с диодами',
    };
    status = errors[result.status] ?? (hasSource ? 'Показания рассчитаны' : 'Нет источника питания');
    circuitStatus.dataset.state = result.status !== 'ok' ? 'short' : (hasSource ? 'ok' : 'idle');
  }
  if (circuitStatus.textContent !== status) circuitStatus.textContent = status;
  for (const element of partLayer.children) {
    const part = partAt(element.dataset.part);
    const { unit, parameter, parameterUnit } = specs[part.type];
    const reading = result.readings?.get(part.id);
    let value;
    if (unit) value = displayReading(reading, unit);
    else if (part.type === 'source') value = '12 В';
    else if (part.type === 'switch') value = part.closed ? 'Замкнут' : 'Разомкнут';
    else if (parameter) value = `${number.format(part[parameter])} ${parameterUnit}`;
    else value = `${number.format(part.resistance)} Ом`;
    const label = element.querySelector('.part-value');
    label.textContent = value;
    if (unit || parameter) element.querySelector('.part-body').setAttribute('aria-label', `${partName(part)}: ${value}`);
    if (part.type === 'lamp') element.dataset.lit = Math.abs(reading) >= .0005;
    if (part.type === 'switch') {
      element.querySelector('.part-icon').innerHTML = schematicIcon(part);
    }
  }
}

function updateSelection() {
  disconnectWire.disabled = selection?.kind !== 'wire';
  if (acTopic) {
    for (const button of palette.querySelectorAll('[data-add]')) {
      button.disabled = parts.some(part => part.type === button.dataset.add);
    }
  }
  const connected = new Set(wires.flatMap(wire => [wire.a, wire.b]));
  for (const element of partLayer.children) {
    element.querySelector('[data-part-body]').setAttribute('aria-pressed', selection?.id === element.dataset.part);
    for (const terminal of element.querySelectorAll('[data-terminal]')) {
      terminal.dataset.connected = connected.has(terminal.dataset.terminal);
      terminal.setAttribute('aria-pressed', pendingTerminal === terminal.dataset.terminal);
    }
  }
  for (const element of wireLayer.querySelectorAll('[data-wire]')) {
    element.setAttribute('aria-pressed', selection?.id === element.dataset.wire);
  }
}

function renderInspector() {
  if (!selection) {
    inspector.innerHTML = '<p>Выберите элемент или провод на схеме.</p>';
    return;
  }
  if (selection.kind === 'wire') {
    const wire = wires.find(item => item.id === selection.id);
    inspector.innerHTML = `<strong class="inspector-label">Провод</strong>
      <p>${terminalName(wire.a)}<br>${terminalName(wire.b)}</p>`;
    return;
  }
  const part = partAt(selection.id);
  let settings = '';
  if (part.type === 'lamp') {
    settings = `<label class="inspector-field">Сопротивление, Ом
      <input type="number" min="0.1" max="1000" step="0.1" value="${part.resistance}" data-parameter="resistance" required>
      <span>От 0,1 до 1000 Ом.</span>
    </label>`;
  }
  if (part.type === 'rheostat') {
    const attributes = `min="0.1" max="30" step="0.1" value="${part.resistance}" data-parameter="resistance"`;
    settings = `<label class="inspector-field">Сопротивление, Ом
      <input type="number" ${attributes} required>
      <span>От 0,1 до 30 Ом.</span>
    </label>
    <input type="range" ${attributes} aria-label="Слайдер сопротивления, Ом">`;
  }
  if (part.type === 'switch') {
    settings = `<button type="button" class="toolbar-button" data-toggle>${part.closed ? 'Разомкнуть ключ' : 'Замкнуть ключ'}</button>`;
  }
  const { parameter, quantity, parameterUnit } = specs[part.type];
  if (parameter) {
    settings = `<label class="inspector-field">${quantity}, ${parameterUnit}
      <input type="number" min="0.01" max="100" step="0.01" value="${part[parameter]}" data-parameter="${parameter}" required>
      <span>От 0,01 до 100 ${parameterUnit}.</span>
    </label>`;
  }
  if (specs[part.type].polar) {
    settings = part.type === 'diode'
      ? '<p>А — анод, К — катод. Порог прямой проводимости — 0,7 В.</p>'
      : '';
    settings += `<button type="button" class="toolbar-button" data-flip aria-pressed="${part.flipped}">Перевернуть клеммы</button>`;
  }
  inspector.innerHTML = `<strong class="inspector-label">${partName(part)}</strong>${settings}
    <button type="button" class="toolbar-button remove-button" data-remove>Удалить элемент</button>`;
}

function render() {
  partLayer.innerHTML = parts.map(partMarkup).join('');
  get('empty-board').hidden = parts.length > 0;
  renderWires();
  updateSelection();
  updateReadings();
  renderInspector();
  updateHint();
}

function updateHint(message) {
  const compact = compactLayout.matches;
  if (!message) {
    if (pendingTerminal) message = compact ? 'Выберите вторую клемму.' : 'Выберите вторую клемму. Esc отменяет соединение.';
    else if (selection?.kind === 'wire') message = compact ? 'Провод выбран.' : 'Нажмите «Отсоединить провод» или Delete.';
    else message = compact ? 'Нажмите две клеммы для соединения.' : wireInstructions;
  }
  if (wireHint.textContent !== message) wireHint.textContent = message;
}

function select(kind, id) {
  selection = id ? { kind, id } : null;
  updateSelection();
  renderInspector();
  updateHint();
}

function cancelWire() {
  pendingTerminal = null;
  previewPoint = null;
  renderPreview();
  updateSelection();
  updateHint();
}

function connectTerminal(terminal) {
  if (pendingTerminal === terminal) {
    cancelWire();
    return;
  }
  if (!pendingTerminal) {
    pendingTerminal = terminal;
    updateSelection();
    updateHint();
    return;
  }
  const duplicate = wires.some(wire => (wire.a === pendingTerminal && wire.b === terminal)
    || (wire.b === pendingTerminal && wire.a === terminal));
  if (!duplicate) wires.push(makeWire(pendingTerminal, terminal));
  cancelWire();
  if (duplicate) {
    updateHint('Эти клеммы уже соединены.');
    return;
  }
  renderWires();
  updateSelection();
  updateReadings();
}

function removeSelected() {
  if (!selection) return;
  const { kind, id } = selection;
  if (kind === 'part') {
    parts = parts.filter(part => part.id !== id);
    wires = wires.filter(wire => !wire.a.startsWith(id + ':') && !wire.b.startsWith(id + ':'));
  } else {
    wires = wires.filter(wire => wire.id !== id);
  }
  selection = null;
  pendingTerminal = null;
  previewPoint = null;
  render();
  scroller.focus({ preventScroll: true });
}

function containedPosition(x, y) {
  return {
    x: Math.max(84, Math.min(board.clientWidth - 84, x)),
    y: Math.max(47, Math.min(board.clientHeight - 47, y)),
  };
}

function nextPosition() {
  const width = Math.min(scroller.clientWidth / scale, board.clientWidth);
  const height = Math.min(scroller.clientHeight / scale, board.clientHeight);
  const left = scroller.scrollLeft / scale;
  const top = scroller.scrollTop / scale;
  const columns = Math.max(1, Math.floor(width / 156));
  const rows = Math.max(1, Math.floor(height / 82));
  for (let i = 0; i < columns * rows; i++) {
    const point = containedPosition(left + width * ((i % columns) + .5) / columns, top + 47 + Math.floor(i / columns) * 82);
    if (!parts.some(part => Math.abs(part.x - point.x) < 144 && Math.abs(part.y - point.y) < 76)) return point;
  }
  return containedPosition(left + width / 2, top + height / 2);
}

function place(button, { x, y } = nextPosition()) {
  if (button.disabled) return;
  const { add: type, resistance } = button.dataset;
  const part = makePart(type, x, y, resistance ? Number(resistance) : undefined);
  parts.push(part);
  selection = { kind: 'part', id: part.id };
  render();
}

function boardPoint(event) {
  const bounds = board.getBoundingClientRect();
  return { x: (event.clientX - bounds.left) / scale, y: (event.clientY - bounds.top) / scale };
}

function movePart(part, element, point) {
  Object.assign(part, point);
  element.style.left = `${part.x}px`;
  element.style.top = `${part.y}px`;
  renderWires();
}

function beginDrag(event) {
  if (!event.isPrimary || event.button !== 0) return;
  const button = event.target.closest('[data-add], [data-part-body]');
  if (!button || button.disabled) return;
  const element = button.closest('[data-part]');
  const part = element ? partAt(element.dataset.part) : null;
  const point = boardPoint(event);
  drag = {
    button, element, part, id: event.pointerId, x: event.clientX, y: event.clientY, active: false,
    offsetX: part ? point.x - part.x : 0,
    offsetY: part ? point.y - part.y : 0,
  };
}

function trackDrag(event) {
  if (drag?.id !== event.pointerId) return;
  if (!drag.active) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    drag.active = true;
    drag.button.setPointerCapture(event.pointerId);
    cancelWire();
    if (drag.part) select('part', drag.part.id);
    else {
      dragGhost = document.createElement('span');
      dragGhost.className = 'drag-ghost';
      dragGhost.textContent = drag.button.getAttribute('aria-label') || drag.button.textContent.trim();
      document.body.append(dragGhost);
    }
  }
  if (drag.part) {
    const point = boardPoint(event);
    movePart(drag.part, drag.element, containedPosition(point.x - drag.offsetX, point.y - drag.offsetY));
  } else {
    dragGhost.style.left = `${event.clientX}px`;
    dragGhost.style.top = `${event.clientY}px`;
  }
}

function finishDrag(event) {
  if (drag?.id !== event.pointerId) return;
  const previous = drag;
  drag = null;
  if (!previous.active) return;
  dragGhost?.remove();
  dragGhost = null;
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
  if (event.type === 'pointercancel' || previous.part) return;
  const bounds = scroller.getBoundingClientRect();
  if (event.clientX >= bounds.left && event.clientX < bounds.left + scroller.clientWidth
    && event.clientY >= bounds.top && event.clientY < bounds.top + scroller.clientHeight) {
    const point = boardPoint(event);
    if (point.x >= 0 && point.x <= board.clientWidth && point.y >= 0 && point.y <= board.clientHeight) {
      place(previous.button, containedPosition(point.x, point.y));
    }
  }
}

document.addEventListener('pointerdown', beginDrag);
document.addEventListener('pointermove', trackDrag);
document.addEventListener('pointerup', finishDrag);
document.addEventListener('pointercancel', finishDrag);
document.addEventListener('click', event => {
  clearTimeout(compactPartClick);
  if (suppressClick) event.stopPropagation();
  if (topicPicker.open && !topicPicker.contains(event.target)) topicPicker.open = false;
}, true);

palette.addEventListener('click', event => {
  const button = event.target.closest('[data-add]');
  if (button) place(button);
});

board.addEventListener('pointermove', event => {
  if (!pendingTerminal || drag?.active) return;
  previewPoint = boardPoint(event);
  renderPreview();
});
board.addEventListener('pointerleave', () => {
  previewPoint = null;
  renderPreview();
});
scroller.addEventListener('click', event => {
  const terminal = event.target.closest('[data-terminal]');
  const part = event.target.closest('[data-part]');
  const wire = event.target.closest('[data-wire]');
  if (terminal) connectTerminal(terminal.dataset.terminal);
  else {
    cancelWire();
    if (part) {
      const { part: id } = part.dataset;
      if (compactLayout.matches && event.detail > 0 && selection?.id !== id && canTogglePart(partAt(id))) {
        // Opening mobile settings moves the board out from under the pointer.
        if (event.detail === 1) compactPartClick = setTimeout(() => select('part', id), 500);
      } else {
        select('part', id);
      }
    }
    else if (wire) select('wire', wire.dataset.wire);
    else select(null, null);
  }
});

function canTogglePart(part) {
  return part.type === 'switch' || specs[part.type].polar;
}

function togglePart(part) {
  if (part.type === 'switch') {
    part.closed = !part.closed;
    inspector.querySelector('[data-toggle]').textContent = part.closed ? 'Разомкнуть ключ' : 'Замкнуть ключ';
    updateReadings();
  } else if (specs[part.type].polar) {
    part.flipped = !part.flipped;
    partLayer.querySelector(`[data-part="${part.id}"]`).dataset.flipped = part.flipped;
    inspector.querySelector('[data-flip]').setAttribute('aria-pressed', part.flipped);
    renderWires();
  }
}

board.addEventListener('dblclick', event => {
  const body = event.target.closest('[data-part-body]');
  if (!body || suppressClick) return;
  const part = partAt(body.closest('[data-part]').dataset.part);
  if (!canTogglePart(part)) return;
  if (selection?.id !== part.id) select('part', part.id);
  togglePart(part);
});

board.addEventListener('keydown', event => {
  const wire = event.target.closest('[data-wire]');
  if (wire && ['Enter', ' '].includes(event.key)) {
    event.preventDefault();
    cancelWire();
    select('wire', wire.dataset.wire);
    return;
  }
  const partBody = event.target.closest('[data-part-body]');
  if (!partBody) return;
  const offsets = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] };
  const offset = offsets[event.key];
  if (!offset) return;
  event.preventDefault();
  const element = partBody.closest('[data-part]');
  const part = partAt(element.dataset.part);
  movePart(part, element, containedPosition(part.x + offset[0], part.y + offset[1]));
});

inspector.addEventListener('input', event => {
  const input = event.target;
  const { parameter } = input.dataset;
  if (!parameter || !input.validity.valid) return;
  const part = partAt(selection.id);
  part[parameter] = input.valueAsNumber;
  for (const other of inspector.querySelectorAll(`[data-parameter="${parameter}"]`)) {
    if (other !== input) other.value = input.value;
  }
  updateReadings(true);
});
inspector.addEventListener('focusout', event => {
  const input = event.target;
  const { parameter } = input.dataset;
  const part = selection?.kind === 'part' ? partAt(selection.id) : null;
  if (!parameter || !part) return;
  if (!input.validity.valid) input.value = part[parameter];
  if (acTopic) updateReadings();
});
inspector.addEventListener('click', event => {
  if (event.target.closest('[data-remove]')) removeSelected();
  if (event.target.closest('[data-flip], [data-toggle]')) togglePart(partAt(selection.id));
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    clearTimeout(compactPartClick);
    if (topicPicker.open) {
      topicPicker.open = false;
      topicPicker.querySelector('summary').focus();
      return;
    }
    cancelWire();
  }
  if (event.key === 'Delete' && !event.target.matches('input, textarea, [contenteditable]') && selection) {
    event.preventDefault();
    removeSelected();
  }
});
disconnectWire.addEventListener('click', removeSelected);
compactLayout.addEventListener('change', () => updateHint());
zoomOut.addEventListener('click', () => stepScale(.8));
zoomIn.addEventListener('click', () => stepScale(1.25));
get('zoom-fit').addEventListener('click', () => {
  followFit = true;
  resizeBoard();
  scroller.scrollTo(0, 0);
});
get('load-example').addEventListener('click', loadExample);
get('clear').addEventListener('click', () => {
  parts = [];
  wires = [];
  resetView();
});

loadExample();
new ResizeObserver(resizeBoard).observe(scroller);
