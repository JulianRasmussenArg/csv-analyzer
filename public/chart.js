import { setText, t } from './i18n.js';

const svgNamespace = 'http://www.w3.org/2000/svg';
const height = 220;
const margin = { top: 24, right: 12, bottom: 28 };
const labelWidth = 80;

const redraws = new WeakMap();
document.addEventListener('languagechange', () => {
  for (const figure of document.querySelectorAll('.chart')) redraws.get(figure)?.();
});

// Takes the `chart` that the API returns with an answer.
export function createChart(chart) {
  const figure = document.createElement('figure');
  figure.className = 'chart';
  const caption = document.createElement('figcaption');
  setText(caption, 'chart.title', chart);
  const plot = document.createElement('div');
  figure.append(caption, plot);

  if (chart.type === 'line') {
    const redraw = () => plot.clientWidth && drawLine(plot, chart);
    redraws.set(figure, redraw);
    new ResizeObserver(redraw).observe(plot);
  } else {
    const redraw = () => drawBars(plot, chart);
    redraws.set(figure, redraw);
    redraw();
  }

  if (chart.type === 'bar' && chart.totalRows > chart.points.length) {
    const note = document.createElement('p');
    note.className = 'hint';
    setText(note, 'chat.moreRows', { shown: chart.points.length, total: chart.totalRows });
    figure.append(note);
  }
  return figure;
}

function drawBars(plot, { points }) {
  const values = points.map(([, value]) => value);
  const low = Math.min(0, ...values);
  const range = Math.max(0, ...values) - low || 1;

  const list = document.createElement('ul');
  list.className = 'bars';
  for (const [name, value] of points) {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'bar-name';
    label.textContent = name ?? '—';
    label.title = label.textContent;

    const track = document.createElement('span');
    track.className = 'bar-track';
    const bar = document.createElement('span');
    bar.className = value < 0 ? 'bar negative' : 'bar';
    bar.style.left = `${((Math.min(0, value) - low) / range) * 100}%`;
    bar.style.width = `${(Math.abs(value) / range) * 100}%`;
    track.append(bar);

    const number = document.createElement('span');
    number.className = 'number';
    number.textContent = formatNumber(value);
    row.append(label, track, number);
    list.append(row);
  }
  plot.replaceChildren(list);
}

function drawLine(plot, chart) {
  const { points, by } = chart;
  const width = plot.clientWidth;
  const ticks = createTicks(points.map(([, value]) => value));
  const compact = Math.max(...ticks.map(Math.abs)) >= 10_000;
  const tickLabels = ticks.map((tick) => formatNumber(tick, compact && { notation: 'compact' }));
  const left = 12 + 7.5 * Math.max(...tickLabels.map((label) => label.length));

  // Places dates by time, so that a missing month leaves a visible gap.
  const times = points.map(([key]) => toTime(key));
  const [first, last] = [times[0], times.at(-1)];
  const x = (time) => left + 6 + ((time - first) / (last - first || 1)) * (width - left - margin.right - 6);
  const [low, high] = [ticks[0], ticks.at(-1)];
  const y = (value) => margin.top + ((high - value) / (high - low)) * (height - margin.top - margin.bottom);
  const spots = points.map(([key, value], i) => ({ key, value, x: x(times[i]), y: y(value) }));

  const svg = element('svg', { width, height, role: 'img', tabindex: 0, 'aria-label': t('chart.title', chart) });
  ticks.forEach((tick, i) => {
    svg.append(
      element('line', { class: 'grid', x1: left, x2: width - margin.right, y1: y(tick), y2: y(tick) }),
      element('text', { x: left - 6, y: y(tick) + 4, 'text-anchor': 'end' }, tickLabels[i]),
    );
  });

  let lastLabel = -Infinity;
  for (const spot of spots) {
    if (spot.x - lastLabel < labelWidth) continue;
    const isFirst = spot === spots[0];
    if (!isFirst && spot.x + labelWidth / 2 > width) break;
    svg.append(
      element(
        'text',
        { x: isFirst ? left : spot.x, y: height - 6, 'text-anchor': isFirst ? 'start' : 'middle' },
        formatPeriod(spot.key, by),
      ),
    );
    lastLabel = spot.x + (isFirst ? labelWidth / 2 : 0);
  }

  svg.append(element('path', { class: 'line', d: `M${spots.map((spot) => `${spot.x},${spot.y}`).join('L')}` }));
  if (spots.length <= width / 16) {
    for (const spot of spots) svg.append(element('circle', { class: 'dot', cx: spot.x, cy: spot.y, r: 4 }));
  }

  const top = spots.reduce((best, spot) => (spot.value > best.value ? spot : best));
  const topAnchor = top.x > width - 50 ? 'end' : top.x < left + 40 ? 'start' : 'middle';
  svg.append(
    element('text', { class: 'top', x: top.x, y: top.y - 10, 'text-anchor': topAnchor }, formatNumber(top.value)),
  );

  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.setAttribute('role', 'status');
  tooltip.hidden = true;
  addReadout(svg, tooltip, spots, width, by);
  plot.replaceChildren(svg, tooltip);
}

// Shows the closest value to the pointer, or the one chosen with the arrow keys.
function addReadout(svg, tooltip, spots, width, by) {
  const crosshair = element('line', { class: 'crosshair', y1: margin.top, y2: height - margin.bottom });
  const dot = element('circle', { class: 'dot', r: 5 });
  const marks = element('g', { visibility: 'hidden' });
  marks.append(crosshair, dot);
  svg.append(marks);
  let current = spots.length - 1;

  const show = (index) => {
    current = Math.max(0, Math.min(spots.length - 1, index));
    const { key, value, x, y } = spots[current];
    crosshair.setAttribute('x1', x);
    crosshair.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    marks.setAttribute('visibility', 'visible');

    const number = document.createElement('strong');
    number.textContent = formatNumber(value);
    tooltip.replaceChildren(number, ` ${formatPeriod(key, by)}`);
    tooltip.hidden = false;
    const half = tooltip.offsetWidth / 2;
    tooltip.style.left = `${Math.max(half, Math.min(width - half, x))}px`;
  };
  const hide = () => {
    marks.setAttribute('visibility', 'hidden');
    tooltip.hidden = true;
  };

  const follow = (event) => {
    const x = event.clientX - svg.getBoundingClientRect().left;
    const distance = (spot) => Math.abs(spot.x - x);
    show(spots.reduce((best, spot, i) => (distance(spot) < distance(spots[best]) ? i : best), 0));
  };
  svg.addEventListener('pointermove', follow);
  svg.addEventListener('pointerdown', follow);
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focus', () => svg.matches(':focus-visible') && show(current));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (event) => {
    const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: spots.length - 1 };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    show(moves[event.key]);
  });
}

// Round numbers from zero, or below it, that cover all the values.
function createTicks(values) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough);
  const start = Math.floor(low / step);
  const count = Math.ceil(high / step) - start;
  return Array.from({ length: Math.max(1, count) + 1 }, (_, i) => Number(((start + i) * step).toPrecision(12)));
}

// Reads 2025, 2025-Q3, 2025-07, 2025-07-31 or a date with a time.
function toTime(key) {
  const quarter = /^(\d{4})-Q(\d)$/.exec(key);
  if (quarter) return Date.UTC(quarter[1], (quarter[2] - 1) * 3);
  const [year, month = 1, day = 1] = key.slice(0, 10).split('-').map(Number);
  const [hours = 0, minutes = 0] = key.slice(11, 16).split(':').map(Number);
  return Date.UTC(year, month - 1, day, hours, minutes);
}

function formatPeriod(key, by) {
  if (by === 'year' || by === 'quarter') return key;
  const options = { timeZone: 'UTC', year: 'numeric', month: 'short', ...(by === 'day' && { day: 'numeric' }) };
  return new Intl.DateTimeFormat(document.documentElement.lang, options).format(toTime(key));
}

function formatNumber(value, options) {
  return value.toLocaleString(document.documentElement.lang, options || undefined);
}

function element(name, attributes = {}, text = '') {
  const node = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.textContent = text;
  return node;
}
