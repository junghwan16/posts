// A stage for the larger pictures: one SVG, drawn over from its numbers whenever one of them changes.
// The pictures are in src/widgets. Their styles come with them, so posts without one pay nothing.
import { button, make, onResize, status } from './controls';
import { MOVE, glide, swap, type Glide, type How } from './motion';

const NS = 'http://www.w3.org/2000/svg';
type Attributes = Record<string, string | number | undefined>;
type Extra = { text?: string; layer?: number; press?: () => void; label?: string; pressed?: boolean };

/** Bikes taken out in each hour of a day. Two rush hours, so a missing evening is easy to see. */
export const RIDES = [38, 22, 14, 9, 11, 34, 96, 214, 342, 238, 176, 188, 224, 206, 198, 212, 268, 386, 462, 344, 246, 188, 132, 78];
export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export const comma = (value: number) => Math.round(value).toLocaleString('ko');

export const STYLE = `
.prose .visual.lab { --look: light-dark(#2f6f9f, #7fb8e0); --wash: light-dark(#2f6f9f1c, #7fb8e026); --good: light-dark(#4b7f5224, #8fbc862b); --bad: light-dark(#b0452d1f, #ee90772b);
  margin: 3rem -1.25rem; padding: 1.4rem 1.25rem 1.5rem; border-radius: 1.1rem; background: var(--surface); --tray: var(--surface-alt); contain: layout style; }
.prose .visual.lab .visual__title { margin: 0; color: var(--ink); font-size: 1.125rem; font-weight: 600; line-height: 1.45; }
.visual .lab__lead { margin: 0.2rem 0 1.1rem; color: var(--secondary); }
.visual .lab__svg { display: block; width: 100%; overflow: visible; margin: 0.4rem 0; font-size: 13px; font-variant-numeric: tabular-nums; -webkit-user-select: none; user-select: none; }
.visual .lab__svg text { fill: var(--ink); }
.visual .lab__svg :is(.dim, .axis) { fill: var(--secondary); }
.visual .lab__svg .axis { font-size: 12px; }
.visual .lab__svg .small { font-size: 12px; }
.visual .lab__svg .bold { font-weight: 600; }
.visual .lab__svg .big { font-size: 22px; font-weight: 700; }
.visual .lab__svg .mid { text-anchor: middle; }
.visual .lab__svg .end { text-anchor: end; }
.visual .lab__svg text.good { fill: var(--green); }
.visual .lab__svg text.bad { fill: var(--red); }
.visual .lab__svg text.look { fill: var(--look); }
.visual .lab__svg text.on { fill: var(--background); }
.visual .lab__svg .paper { fill: var(--background); }
.visual .lab__svg .tray { fill: var(--surface-alt); }
.visual .lab__svg .halo { paint-order: stroke; stroke: var(--surface); stroke-width: 5px; stroke-linejoin: round; }
.visual .lab__svg .halo.on-tray { stroke: var(--surface-alt); }
.visual .lab__svg .rule { stroke: var(--line-strong); stroke-width: 1; fill: none; }
.visual .lab__svg .ink { fill: var(--ink); }
.visual .lab__svg .soft { fill: var(--secondary); }
.visual .lab__svg .pale { fill: var(--line-strong); }
.visual .lab__svg .f-good { fill: var(--green); }
.visual .lab__svg .f-bad { fill: var(--red); }
.visual .lab__svg .f-look { fill: var(--look); }
.visual .lab__svg .w-good { fill: var(--good); }
.visual .lab__svg .w-bad { fill: var(--bad); }
.visual .lab__svg .w-look { fill: var(--wash); }
.visual .lab__svg .line { fill: none; stroke: var(--secondary); stroke-width: 1.75; stroke-linecap: round; }
.visual .lab__svg .line.look { stroke: var(--look); }
.visual .lab__svg .line.good { stroke: var(--green); }
.visual .lab__svg .line.bad { stroke: var(--red); stroke-dasharray: 2 5; }
.visual .lab__svg .hands { fill: none; stroke: var(--background); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.visual .lab__svg .line.thin { stroke-width: 1; }
.visual .lab__svg .ring { fill: var(--background); stroke: var(--ink); stroke-width: 2.5; }
.visual .lab__svg .ring.look { stroke: var(--look); }
.visual .lab__svg .ring.good { stroke: var(--green); }
.visual .lab__svg .ring.bad { stroke: var(--red); }
.visual .lab__svg .gap { fill: none; stroke: var(--red); stroke-width: 1; stroke-dasharray: 2 2; }
.visual .lab__svg .frame { fill: none; stroke: var(--look); stroke-width: 2; }
.visual .lab__svg .hit { fill: transparent; cursor: pointer; }
.visual .lab__svg .grab { fill: transparent; cursor: ew-resize; touch-action: pan-y; }
.visual .lab__svg :is(.hit, .grab):focus { outline: none; }
.visual .lab__svg :is(.hit, .grab):focus-visible { stroke: var(--ink); stroke-width: 2; }
.visual .lab__said { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 0.6rem; min-height: 4.95em; margin-top: 0.9rem; }
.visual .lab__said::before { content: ''; width: 0.625rem; height: 0.625rem; margin-top: 0.5em; border-radius: 50%; background: var(--secondary); transition: background var(--quick); }
.visual .lab__said[data-tone='good']::before { background: var(--green); }
.visual .lab__said[data-tone='bad']::before { background: var(--red); }
.visual .lab__said[data-tone='look']::before { background: var(--look); }
.visual .lab__said b { display: block; color: var(--ink); font-weight: 600; }
.visual .lab__said span { display: block; }
.visual.lab .lab__code { margin: 1.1rem 0 0; }
.visual.lab .lab__code .is-key { color: #9fd0f0; }
.visual.lab .visual__acts { margin: 0.9rem 0 0; }
.visual.lab .controls { margin: 0 0 0.9rem; }
.visual.lab .choice[aria-pressed='true'] { color: var(--ink); }
@media (max-width: 40rem) { .prose .visual.lab { margin-inline: -0.75rem; padding: 1.1rem 0.75rem 1.2rem; } .visual .lab__said { min-height: 6.6em; } }
@media print { .visual.lab :is(.visual__acts, .controls) { display: none; } }
`;

let styled = false;

export type Stage = ReturnType<typeof stage>;

/**
 * `height` gives how tall the picture is for a width, and `draw` puts everything in it. Both are called again on
 * every change. `v` is a number that springs to where the last drawing wanted it.
 */
export function stage(figure: HTMLElement, { lead, height, draw }: { lead: string; height: (wide: number) => number; draw: (wide: number) => void }) {
  if (!styled) {
    styled = true;
    document.head.append(make('style', '', STYLE));
  }
  figure.classList.add('lab');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'lab__svg');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', figure.getAttribute('aria-label') ?? '');
  const layers = Array.from({ length: 4 }, () => svg.appendChild(document.createElementNS(NS, 'g')));
  const nodes = new Map<string, { node: SVGElement; old: Record<string, string>; press?: () => void }>();
  let used = new Set<string>();
  let wide = 0;
  let shown = '';
  let drawing = false;
  let asked = false;

  /** The same key is the same thing, so it only gets what has changed. What is no longer drawn goes away. */
  function put(key: string, tag: string, attributes: Attributes, { text, layer = 1, press, label, pressed }: Extra = {}) {
    used.add(key);
    let one = nodes.get(key);
    if (!one) {
      const node = document.createElementNS(NS, tag);
      layers[layer].append(node);
      one = { node, old: {} };
      nodes.set(key, one);
      if (press) {
        const made = one;
        node.setAttribute('role', 'button');
        node.setAttribute('tabindex', '0');
        node.addEventListener('click', () => made.press?.());
        node.addEventListener('keydown', (event) => {
          if ((event as KeyboardEvent).key !== 'Enter' && (event as KeyboardEvent).key !== ' ') return;
          event.preventDefault();
          made.press?.();
        });
      }
    }
    one.press = press;
    const all: Attributes = { ...attributes, 'aria-label': label, 'aria-pressed': pressed === undefined ? undefined : String(pressed) };
    for (const [name, raw] of Object.entries(all)) {
      const value = raw === undefined ? '' : typeof raw === 'number' ? String(Math.round(raw * 100) / 100) : raw;
      if (one.old[name] === value) continue;
      one.old[name] = value;
      if (raw === undefined) one.node.removeAttribute(name);
      else one.node.setAttribute(name, value);
    }
    if (text !== undefined && one.old['#'] !== text) one.node.textContent = one.old['#'] = text;
    return one.node;
  }

  const springs = new Map<string, Glide>();
  const redraw = () => {
    if (drawing) return;
    if (asked) return;
    asked = true;
    requestAnimationFrame(() => {
      asked = false;
      paint();
    });
  };
  /** Set while the whole picture changes size, so it does not fly apart. */
  let jumping = true;
  function v(key: string, goal: number, how: How = MOVE) {
    let spring = springs.get(key);
    if (!spring) springs.set(key, (spring = glide(goal, redraw)));
    else if (spring.goal() !== goal) jumping ? spring.jump(goal) : spring.to(goal, how);
    return spring.get();
  }

  function paint() {
    if (!wide) return;
    drawing = true;
    used = new Set();
    const box = `0 0 ${wide} ${height(wide)}`;
    if (box !== shown) {
      shown = box;
      svg.setAttribute('viewBox', box);
      svg.setAttribute('height', String(height(wide)));
    }
    draw(wide);
    for (const [key, { node }] of nodes) {
      if (used.has(key)) continue;
      node.remove();
      nodes.delete(key);
      springs.forEach((_, name) => name.startsWith(`${key}:`) && springs.delete(name));
    }
    drawing = false;
  }

  const title = figure.querySelector('.visual__title')!;
  title.after(make('p', 'lab__lead', lead));
  figure.append(svg);

  /** A strip to take hold of and pull sideways. Gives the place of the finger, and answers the arrow keys. */
  const pulls = new Map<string, { at: (x: number) => void; step: (by: number) => void }>();
  function grab(key: string, box: Attributes, label: string, value: string, at: (x: number) => void, step: (by: number) => void) {
    const isNew = !nodes.has(key);
    pulls.set(key, { at, step });
    const node = put(key, 'rect', { class: 'grab', rx: 8, ...box, role: 'slider', tabindex: 0, 'aria-valuetext': value, 'aria-valuenow': 0 }, { layer: 3, label });
    if (!isNew) return;
    let left = 0;
    let off = 0;
    let down = false;
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      left = svg.getBoundingClientRect().left;
      const own = node.getBoundingClientRect();
      off = event.clientX - (own.left + own.width / 2);
      down = true;
      node.setPointerCapture(event.pointerId);
      (node as unknown as HTMLElement).focus({ preventScroll: true });
    });
    node.addEventListener('pointermove', (event) => down && pulls.get(key)?.at(event.clientX - left - off));
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(end, () => (down = false));
    node.addEventListener('keydown', (event) => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[(event as KeyboardEvent).key];
      if (!by) return;
      event.preventDefault();
      pulls.get(key)?.step(by * ((event as KeyboardEvent).shiftKey ? 6 : 1));
    });
  }

  const spoken = status();
  const said = make('div', 'lab__said');
  const [head, body] = [make('b'), make('span')];
  const words = make('div');
  words.append(head, body);
  said.append(words);
  let told = '';
  /** What the picture comes to, in words. Read out when it changes. */
  function say(tone: 'good' | 'bad' | 'look' | 'plain', first: string, rest: string) {
    said.dataset.tone = tone;
    const text = `${first} ${rest}`;
    if (text === told) return;
    if (told) {
      swap(head, first);
      swap(body, rest);
      spoken.textContent = text;
    } else {
      head.textContent = first;
      body.textContent = rest;
    }
    told = text;
  }

  return {
    svg,
    put,
    v,
    grab,
    say,
    redraw,
    /** Call once, after everything else has been added to the figure. */
    begin() {
      figure.append(said, spoken);
      onResize([figure], () => {
        // The padding is known, so there is no need to measure the picture itself.
        const box = figure.clientWidth - (window.innerWidth <= 640 ? 24 : 40);
        if (box <= 0 || box === wide) return;
        wide = box;
        jumping = true;
        paint();
        jumping = false;
      });
    },
  };
}

export const rect = (x: number, y: number, width: number, height: number, rx = 6): Attributes => ({ x, y, width: Math.max(width, 0), height: Math.max(height, 0), rx });

/** Code that follows the picture. Lines marked with "*" in front are the ones it is about. */
export function codeBlock() {
  const node = make('pre', 'lab__code');
  let shown = '';
  return {
    node,
    write(lines: string[]) {
      const text = lines.join('\n');
      if (text === shown) return;
      const old = new Set(shown.split('\n'));
      node.replaceChildren(
        ...lines.map((line) => {
          const key = line.startsWith('*');
          const part = make('code', key ? 'is-key' : '', (key ? line.slice(1) : line) || ' ');
          if (shown && !old.has(line)) part.classList.add('is-new');
          return part;
        })
      );
      shown = text;
    },
  };
}

export function acts(...all: [string, () => void, boolean?][]) {
  const row = make('div', 'visual__acts');
  const made = all.map(([name, act, main]) => {
    const node = button(`visual__act${main ? ' visual__act--main' : ''}`, name);
    node.addEventListener('click', act);
    row.append(node);
    return node;
  });
  return { row, buttons: made };
}

export function controls(...all: { title: HTMLElement; group: HTMLElement }[]) {
  const box = make('div', 'controls');
  for (const { title, group } of all) box.append(title, group);
  return box;
}
