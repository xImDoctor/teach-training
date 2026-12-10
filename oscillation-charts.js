import { createOscillation } from './oscillations.js';

const plots = [
  { field: 'charge', title: 'Заряд конденсатора', axis: 'q, Кл', unit: 'Кл', amplitude: 'chargeAmplitude' },
  { field: 'current', title: 'Ток в катушке', axis: 'I, А', unit: 'А', amplitude: 'currentAmplitude' },
  { field: 'capacitorEnergy', title: 'Энергия конденсатора', axis: 'E, Дж', unit: 'Дж', energy: true },
  { field: 'inductorEnergy', title: 'Энергия катушки', axis: 'E, Дж', unit: 'Дж', energy: true },
];
const cell = 28;
const columns = 14;
const rows = 8;
const left = 60;
const top = 26;
const width = columns * cell;
const height = rows * cell;
const right = left + width;
const bottom = top + height;
const viewWidth = right + 26;
const viewHeight = bottom + 32;
const digits = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 });

function format(value) {
  return digits.format(Math.abs(value) < .00005 ? 0 : value);
}

function niceStep(minimum) {
  const magnitude = 10 ** Math.floor(Math.log10(minimum));
  return ([1, 2, 2.5, 5, 10].find(factor => factor * magnitude >= minimum) ?? 10) * magnitude;
}

function plotX(time, timeMax) {
  return left + time * width / timeMax;
}

function sameParameters(first, second) {
  return first.capacitance === second.capacitance && first.inductance === second.inductance;
}

function grid(timeMax, minimum, maximum, axis) {
  let markup = '';
  for (let column = 0; column <= columns; column++) {
    const x = left + column * cell;
    const major = column % 2 === 0;
    markup += `<path class="chart-grid ${major ? 'chart-grid-major' : ''}" d="M${x} ${top}V${bottom}"/>`;
    if (major) markup += `<text x="${x}" y="${bottom + 19}" text-anchor="middle">${format(timeMax * column / columns)}</text>`;
  }
  for (let row = 0; row <= rows; row++) {
    const y = top + row * cell;
    const major = row % 2 === 0;
    markup += `<path class="chart-grid ${major ? 'chart-grid-major' : ''}" d="M${left} ${y}H${right}"/>`;
    if (major) markup += `<text x="${left - 7}" y="${y + 5}" text-anchor="end">${format(maximum - (maximum - minimum) * row / rows)}</text>`;
  }
  const zeroY = bottom + minimum * height / (maximum - minimum);
  return markup + `<path class="chart-axis" d="M${left} ${top}V${bottom}M${left} ${zeroY}H${right}"/>
    <text x="${left}" y="17">${axis}</text><text x="${right}" y="17" text-anchor="end">t, с</text>`;
}

function curve(model, field, timeMax, y, extraClass = '') {
  const samples = Math.max(240, Math.ceil(32 * timeMax / model.period));
  const points = [];
  for (let step = 0; step <= samples; step++) {
    const time = step * timeMax / samples;
    points.push(`${plotX(time, timeMax).toFixed(2)},${y(model.at(time)[field]).toFixed(2)}`);
  }
  return `<polyline class="chart-series ${extraClass}" points="${points.join(' ')}"/>`;
}

export function createOscillationView(root) {
  const placeholder = root.querySelector('#oscillation-placeholder');
  const results = root.querySelector('#oscillation-results');
  const compare = root.querySelector('#compare-charge');
  const comparisonField = root.querySelector('#comparison-field');
  const comparisonInput = root.querySelector('#comparison-capacitance');
  const timeControl = root.querySelector('#oscillation-time');
  const timeValue = root.querySelector('#oscillation-time-value');
  const previousLabel = root.querySelector('#previous-experiment');
  const cards = root.querySelector('#oscillation-charts');
  let circuit;
  let model;
  let topology;
  let lastExperiment;
  let previousExperiment;
  let previousModel;
  let alternateCapacitance = comparisonInput.valueAsNumber;
  let alternate;
  let timeMax = 1;
  let scales = [];

  function showTime(requestedTime) {
    const time = Math.max(0, Math.min(timeMax, requestedTime));
    timeControl.value = time;
    timeValue.value = `${format(time)} с`;
    const values = model.at(time);
    const otherCharge = alternate?.at(time).charge;
    for (const [index, card] of [...cards.children].entries()) {
      const { field, unit } = plots[index];
      const x = plotX(time, timeMax);
      const marker = card.querySelector('.chart-point');
      card.querySelector('.chart-cursor').setAttribute('d', `M${x} ${top}V${bottom}`);
      marker.setAttribute('cx', x);
      marker.setAttribute('cy', scales[index](values[field]));
      const value = `${format(values[field])} ${unit}`;
      card.querySelector('.chart-readout').textContent = field === 'charge' && alternate
        ? `При t = ${format(time)} с: C₁ — ${value}, C₂ — ${format(otherCharge)} ${unit}`
        : `При t = ${format(time)} с: ${value}`;
    }
  }

  function renderCharts(time = 0) {
    comparisonField.hidden = !compare.checked;
    alternate = compare.checked ? createOscillation(alternateCapacitance, circuit.inductance) : null;
    const longestPeriod = Math.max(model.period, alternate?.period ?? 0, previousModel?.period ?? 0);
    timeMax = (columns / 2) * niceStep(2 * longestPeriod / (columns / 2));
    timeControl.max = timeMax;
    scales = [];
    cards.innerHTML = plots.map(plot => {
      const { field, title, axis, unit, energy, amplitude } = plot;
      const comparison = field === 'charge' ? alternate : null;
      const amplitudeValue = energy ? model.energyMaximum / 2 : model[amplitude];
      const highest = energy
        ? Math.max(model.energyMaximum, previousModel?.energyMaximum ?? 0)
        : Math.max(amplitudeValue, comparison?.chargeAmplitude ?? 0, previousModel?.[amplitude] ?? 0);
      const majorSteps = energy ? rows / 2 : rows / 4;
      const maximum = niceStep(highest / majorSteps) * majorSteps;
      const minimum = energy ? 0 : -maximum;
      const y = value => bottom - (value - minimum) * height / (maximum - minimum);
      scales.push(y);
      const statistic = `Период ${format(energy ? model.period / 2 : model.period)} с · Амплитуда ${format(amplitudeValue)} ${unit}`;
      const legend = comparison ? `<ul class="chart-legend">
        <li>C₁ = ${format(circuit.capacitance)} Ф</li>
        <li>C₂ = ${format(alternateCapacitance)} Ф · период ${format(comparison.period)} с · амплитуда ${format(comparison.chargeAmplitude)} Кл</li>
      </ul>` : '';
      return `<article class="card chart-card">
        <h3>${title}</h3>
        <p class="chart-stats">${statistic}${energy ? ` · Максимум ${format(model.energyMaximum)} ${unit}` : ''}</p>
        ${legend}
        <svg class="chart-plot" viewBox="0 0 ${viewWidth} ${viewHeight}" role="img" aria-label="${title} в зависимости от времени">
          ${grid(timeMax, minimum, maximum, axis)}
          ${previousModel ? curve(previousModel, field, timeMax, y, 'chart-series-previous') : ''}
          ${curve(model, field, timeMax, y)}
          ${comparison ? curve(comparison, field, timeMax, y, 'chart-series-comparison') : ''}
          <path class="chart-cursor" fill="none"/>
          <circle class="chart-point" r="4"/>
        </svg>
        <p class="chart-readout"></p>
      </article>`;
    }).join('');
    showTime(time);
  }

  compare.addEventListener('change', () => renderCharts(timeControl.valueAsNumber));
  comparisonInput.addEventListener('input', () => {
    if (!comparisonInput.validity.valid) return;
    alternateCapacitance = comparisonInput.valueAsNumber;
    renderCharts(timeControl.valueAsNumber);
  });
  comparisonInput.addEventListener('blur', () => {
    comparisonInput.value = alternateCapacitance;
  });
  timeControl.addEventListener('input', () => showTime(timeControl.valueAsNumber));
  cards.addEventListener('click', event => {
    const plot = event.target.closest('.chart-plot');
    if (!plot) return;
    const bounds = plot.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * viewWidth / bounds.width;
    showTime((x - left) * timeMax / width);
  });

  return (next, nextTopology, preview) => {
    const time = topology === nextTopology && circuit?.status === 'running' && sameParameters(circuit, next)
      ? timeControl.valueAsNumber
      : 0;
    if (topology !== nextTopology) {
      topology = nextTopology;
      lastExperiment = null;
      previousExperiment = null;
    }
    circuit = next;
    results.hidden = circuit.status !== 'running';
    placeholder.hidden = !results.hidden;
    if (results.hidden) {
      placeholder.textContent = circuit.status === 'open'
        ? 'Дважды щёлкните по обозначению ключа, чтобы замкнуть его.'
        : 'Соедините конденсатор, катушку и ключ в один замкнутый контур.';
      return;
    }
    const changed = lastExperiment && !sameParameters(lastExperiment, next);
    const previous = changed ? lastExperiment : previousExperiment;
    if (!preview) {
      lastExperiment = next;
      previousExperiment = previous;
    }
    previousModel = previous ? createOscillation(previous.capacitance, previous.inductance) : null;
    previousLabel.hidden = !previous;
    if (previous) {
      previousLabel.textContent = `Предыдущий опыт: C = ${format(previous.capacitance)} Ф, L = ${format(previous.inductance)} Гн`;
    }
    model = createOscillation(circuit.capacitance, circuit.inductance);
    renderCharts(time);
  };
}
