// Snow drawn with dots on a grid. It falls through the page and settles on the letters themselves:
// every line of text is measured, and the top of its ink becomes a ledge that dots pile up on.

const HEADINGS = '.post-list__title, .article-title, .post-nav__title, .prose :is(h2, h3, h4, h5, h6)';
const LINES =
  '.post-year__label, .post-list__date, .post-list__description:not(.reading-list__note), .reading-list__meta,' +
  '.reading-list__note p, .article-meta, .article-toc summary, .prose p, .prose li, .prose th, .prose figcaption,' +
  '.post-nav__label, .article-footer__links a, .site-header__nav a, .site-header__name:not(:has(.ascii-name))';
const BOXES = '.code-block, .prose pre, .prose blockquote, .prose img';
/** Text that rests inside a box, under its snow, or that moves on its own. */
const SHELTERED = '.code-block pre, blockquote p, blockquote li, .visual p, .visual li, li:has(> p:first-child), .diagram *';
/** Whatever flakes pass behind. */
const SOLID = `${HEADINGS}, ${LINES}, .prose pre, .prose blockquote, .prose img, .prose table, .visual, .diagram`;

const CELL = 8;
const TICK = 1000 / 18;
/** How far above and below the screen the canvas reaches, so scrolling never shows its edge. */
const MARGIN = 280;

interface Ledge {
  pitch: number;
  dot: number;
  /** First column, in units of pitch from the left of the page */
  start: number;
  /** How far the rows are moved down, so the lowest one rests right on the letters */
  shift: number;
  /** The row the lowest dot of each column sits in, or NONE where nothing holds it */
  base: Int32Array;
  height: Uint8Array;
  limit: Uint8Array;
  top: number;
  bottom: number;
  count: number;
  room: number;
  /** Headings fill sooner than running text. */
  pace: number;
}

interface Flake {
  x: number;
  y: number;
  speed: number;
  kind: number;
  ledge?: Ledge;
}

interface Puff {
  x: number;
  y: number;
  dx: number;
  dy: number;
  life: number;
}

const NONE = -1;
const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });

/* The ink of a letter */

interface Glyph {
  left: number;
  /** For each pixel column, how far the ink reaches above the baseline, or NONE */
  rise: Int16Array;
}

const glyphs = new Map<string, Glyph>();

function glyphOf(char: string, font: string, size: number): Glyph {
  const key = font + char;
  const known = glyphs.get(key);
  if (known) return known;

  const pad = Math.ceil(size * 0.25);
  const width = Math.ceil(size * 1.3) + pad * 2;
  const baseline = Math.ceil(size * 1.1);
  const height = Math.ceil(size * 1.4);
  const ctx = probe!;
  if (ctx.canvas.width < width || ctx.canvas.height < height) {
    ctx.canvas.width = Math.max(ctx.canvas.width, width);
    ctx.canvas.height = Math.max(ctx.canvas.height, height);
  }
  ctx.clearRect(0, 0, width, height);
  ctx.font = font;
  ctx.fillText(char, pad, baseline);
  const { data } = ctx.getImageData(0, 0, width, height);
  const rise = new Int16Array(width).fill(NONE);
  // Only ink in the upper part holds snow, so commas and full stops stay bare.
  const lowest = baseline - size * 0.28;
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < lowest; y += 1) {
      if (data[(y * width + x) * 4 + 3] > 90) {
        rise[x] = baseline - y;
        break;
      }
    }
  }
  const glyph = { left: -pad, rise };
  glyphs.set(key, glyph);
  return glyph;
}

/* Ledges */

function ledgeFrom(tops: Float32Array, start: number, pitch: number, dot: number, layers: number, pace: number) {
  const size = tops.length;
  const base = new Int32Array(size).fill(NONE);
  const gap = (pitch - dot) / 2;
  const sorted = Array.from(tops).filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return undefined;
  const shift = (sorted[Math.floor(sorted.length * 0.25)] - 0.75 + gap) % pitch;
  for (let c = 0; c < size; c += 1) {
    if (tops[c] < Infinity) base[c] = Math.floor((tops[c] - 0.6 + gap - shift) / pitch) - 1;
  }
  // Snow bridges the sliver between two letters, but not the space between words.
  for (let c = 1; c < size - 1; c += 1) {
    if (tops[c] === Infinity && tops[c - 1] < Infinity && tops[c + 1] < Infinity) {
      base[c] = Math.max(base[c - 1], base[c + 1]);
    }
  }
  // It lies across small dents too.
  for (let wide = 1; wide <= 2; wide += 1) {
    for (let c = 1; c + wide < size; c += 1) {
      const rim = Math.max(base[c - 1], base[c + wide]);
      if (base[c - 1] === NONE || base[c + wide] === NONE) continue;
      const dent = base.subarray(c, c + wide);
      if (dent.every((row) => row > rim)) dent.fill(rim);
    }
  }

  const limit = new Uint8Array(size);
  let room = 0;
  let top = Infinity;
  let bottom = 0;
  for (let c = 0, run = 0; c < size; c += 1) {
    run = base[c] === NONE ? 0 : run + 1;
    limit[c] = run;
  }
  for (let c = size - 1, run = 0; c >= 0; c -= 1) {
    run = base[c] === NONE ? 0 : run + 1;
    if (!run) continue;
    const swell = 0.62 + 0.38 * Math.sin((start + c) * 0.31 + layers) * Math.sin((start + c) * 0.117 + 2);
    limit[c] = Math.max(1, Math.min(limit[c], run, Math.round(layers * (swell + 0.12))));
    room += limit[c];
    top = Math.min(top, (base[c] - layers) * pitch + shift);
    bottom = Math.max(bottom, (base[c] + 1) * pitch + shift);
  }
  if (!room) return undefined;
  const height = new Uint8Array(size);
  return { pitch, dot, start, shift, base, height, limit, top, bottom, count: 0, room, pace } satisfies Ledge;
}

interface Line {
  top: number;
  bottom: number;
  marks: { glyph: Glyph; x: number; baseline: number }[];
}

function linesOf(element: Element, onlyFirst: boolean): Line[] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lines: Line[] = [];
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.data.trim() || !node.parentElement) continue;
    const style = getComputedStyle(node.parentElement);
    const size = parseFloat(style.fontSize);
    const font = `${style.fontStyle} ${style.fontWeight} ${size}px ${style.fontFamily}`;
    probe!.font = font;
    const metrics = probe!.measureText('가');
    const ascent = metrics.fontBoundingBoxAscent;
    const tall = ascent + metrics.fontBoundingBoxDescent;
    let index = 0;
    for (const char of node.data) {
      range.setStart(node, index);
      index += char.length;
      if (!char.trim()) continue;
      range.setEnd(node, index);
      const rect = range.getClientRects()[0];
      if (!rect?.width) continue;
      const top = rect.top + window.scrollY;
      const middle = top + rect.height / 2;
      let line = lines.at(-1);
      if (!line || middle > line.bottom || middle < line.top) {
        if (onlyFirst && line) return lines;
        line = { top, bottom: top + rect.height, marks: [] };
        lines.push(line);
      }
      line.marks.push({
        glyph: glyphOf(char, font, size),
        x: rect.left + window.scrollX,
        baseline: top + (rect.height - tall) / 2 + ascent,
      });
    }
  }
  return lines;
}

function textLedges(element: Element, heading: boolean): Ledge[] {
  const size = parseFloat(getComputedStyle(element).fontSize);
  const pitch = size > 27 ? 4 : 3;
  const dot = size > 27 ? 2.5 : heading ? 2 : 1.75;
  const layers = size > 27 ? 5 : heading ? 4 : 2;
  // A paragraph is one block: its first line shelters the rest.
  return linesOf(element, !heading).flatMap(({ marks }) => {
    const first = Math.floor(Math.min(...marks.map(({ glyph, x }) => x + glyph.left)) / pitch) - 1;
    const last = Math.ceil(Math.max(...marks.map(({ glyph, x }) => x + glyph.left + glyph.rise.length)) / pitch) + 1;
    const tops = new Float32Array(last - first + 1).fill(Infinity);
    for (const { glyph, x, baseline } of marks) {
      for (let i = 0; i < glyph.rise.length; i += 1) {
        if (glyph.rise[i] === NONE) continue;
        const column = Math.floor((x + glyph.left + i + 0.5) / pitch) - first;
        tops[column] = Math.min(tops[column], baseline - glyph.rise[i]);
      }
    }
    return ledgeFrom(tops, first, pitch, dot, layers, heading ? 1 : 0.6) ?? [];
  });
}

function boxLedge(element: Element): Ledge[] {
  const rect = element.getBoundingClientRect();
  if (rect.width < 40) return [];
  const pitch = 3;
  const inset = Math.min(10, parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0);
  const first = Math.ceil((rect.left + window.scrollX + inset) / pitch);
  const last = Math.floor((rect.right + window.scrollX - inset) / pitch);
  const tops = new Float32Array(last - first).fill(rect.top + window.scrollY);
  return [ledgeFrom(tops, first, pitch, 2, 4, 0.8) ?? []].flat();
}

/** The name in the header is a picture made of characters, so snow settles on every stroke of it. */
function nameLedges(element: Element): Ledge[] {
  const rect = element.getBoundingClientRect();
  const rows = (element.textContent ?? '').replace(/\n$/, '').split('\n');
  const columns = Math.max(...rows.map((row) => row.length));
  if (!rect.width || !columns) return [];
  const width = rect.width / columns;
  const tall = rect.height / rows.length;
  const pitch = width < 5 ? 3 : 4;
  const inked = (row: number, column: number) => row >= 0 && (rows[row]?.[column] ?? ' ') !== ' ';
  const drop: Record<string, number> = { '.': 0.7, ':': 0.42, '+': 0.36 };
  const start = Math.floor((rect.left + window.scrollX) / pitch);
  const size = Math.ceil((columns * width) / pitch) + 1;

  return rows.flatMap((row, r) => {
    const tops = new Float32Array(size).fill(Infinity);
    let layers = 5;
    for (let c = 0; c < size; c += 1) {
      const column = Math.floor(((start + c + 0.5) * pitch - rect.left - window.scrollX) / width);
      if (!inked(r, column) || inked(r - 1, column) || inked(r - 2, column)) continue;
      tops[c] = rect.top + window.scrollY + (r + (drop[row[column]] ?? 0.16)) * tall;
      if (inked(r - 3, column) || inked(r - 4, column)) layers = 3;
    }
    return ledgeFrom(tops, start, pitch, pitch === 4 ? 2.5 : 2, layers, 1.3) ?? [];
  });
}

/* The page */

const layer = document.querySelector<HTMLElement>('.snow');
const [pileCanvas, flakeCanvas] = layer?.querySelectorAll('canvas') ?? [];
const piles = pileCanvas?.getContext('2d');
const air = flakeCanvas?.getContext('2d');
/** The table of contents stays on screen while the page scrolls, so it is looked up as it goes. */
const rail = document.querySelector<HTMLElement>('.toc-rail');
const toggle = document.querySelector<HTMLButtonElement>('.snow-toggle');

let ledges: Ledge[] = [];
let solid = new Uint8Array(0);
let solidWidth = 0;
let pageWidth = 0;
let pageHeight = 0;
/** The part of the page the canvases cover now */
let from = 0;
let to = 0;
let scale = 1;
let color = '#888';
let on = true;
let clock = 0;
let flakes: Flake[] = [];
let puffs: Puff[] = [];
let near: Ledge[] = [];

function measure() {
  const before = ledges;
  pageWidth = root.clientWidth;
  pageHeight = Math.ceil(document.body.getBoundingClientRect().height);

  ledges = [
    ...Array.from(document.querySelectorAll('.ascii-name'), nameLedges),
    ...Array.from(document.querySelectorAll(HEADINGS), (element) => textLedges(element, true)),
    ...Array.from(document.querySelectorAll(LINES), (element) =>
      element.matches(SHELTERED) || element.closest('.visual') ? [] : textLedges(element, false)
    ),
    ...Array.from(document.querySelectorAll(BOXES), (element) => (element.matches(SHELTERED) ? [] : boxLedge(element))),
  ].flat();

  // Keep the snow that already lies on lines that stayed the same; refill the ones that moved or wrapped.
  const same = new Map(before.map((ledge) => [shapeOf(ledge), ledge]));
  for (const ledge of ledges) {
    const old = same.get(shapeOf(ledge));
    if (!old) continue;
    ledge.height.set(old.height);
    ledge.count = old.count;
  }

  solidWidth = Math.ceil(pageWidth / CELL);
  solid = new Uint8Array(solidWidth * Math.ceil(pageHeight / CELL + 1));
  const range = document.createRange();
  for (const element of document.querySelectorAll(SOLID)) {
    range.selectNodeContents(element);
    const rects = element.matches('pre, blockquote, img, table, .visual, .diagram')
      ? [element.getBoundingClientRect()]
      : range.getClientRects();
    for (const rect of rects) {
      const top = rect.top + window.scrollY;
      // Close the gap to the next line, so nothing flickers inside a paragraph.
      const bottom = rect.bottom + window.scrollY + rect.height * 0.3;
      for (let y = Math.floor(top / CELL); y * CELL < bottom; y += 1) {
        for (let x = Math.max(0, Math.floor(rect.left / CELL)); x * CELL < Math.min(rect.right, pageWidth); x += 1) {
          solid[y * solidWidth + x] = 1;
        }
      }
    }
  }
  for (const element of document.querySelectorAll('.ascii-name')) {
    const rect = element.getBoundingClientRect();
    const rows = (element.textContent ?? '').split('\n').filter(Boolean);
    const width = rect.width / Math.max(...rows.map((row) => row.length));
    for (const [r, row] of rows.entries()) {
      for (let c = 0; c < row.length; c += 1) {
        if (row[c] === ' ') continue;
        const x = Math.floor((rect.left + (c + 0.5) * width) / CELL);
        const y = Math.floor((rect.top + window.scrollY + ((r + 0.5) * rect.height) / rows.length) / CELL);
        solid[y * solidWidth + x] = 1;
      }
    }
  }
  cover(true);
}

function shapeOf({ pitch, base }: Ledge) {
  let low = Infinity;
  for (const row of base) if (row !== NONE && row < low) low = row;
  return `${pitch}:${base.length}:${base.reduce((sum, row, i) => (row === NONE ? sum : (sum * 31 + row - low + i) | 0), 7)}`;
}

/** Move the canvases to the part of the page on screen. They scroll with the page in between. */
function cover(force = false) {
  const top = window.scrollY;
  const bottom = top + window.innerHeight;
  if (!force && (!from || top - from > 60) && (to >= pageHeight || to - bottom > 60)) return;

  from = Math.max(0, Math.floor(top - MARGIN));
  to = Math.min(pageHeight, Math.ceil(bottom + MARGIN));
  scale = Math.min(window.devicePixelRatio || 1, 2);
  const height = Math.max(1, to - from);
  for (const canvas of [pileCanvas, flakeCanvas]) {
    canvas.width = Math.round(pageWidth * scale);
    canvas.height = Math.round(height * scale);
    canvas.style.width = `${pageWidth}px`;
    canvas.style.height = `${height}px`;
    canvas.style.top = `${from}px`;
  }
  near = ledges.filter((ledge) => ledge.bottom > from && ledge.top < to);
  // Snow kept falling on the lines that were out of sight.
  if (on) for (const ledge of near) settle(ledge, Infinity);
  drawPiles();

  const wanted = still.matches || !on ? 0 : Math.round((pageWidth * height) / (document.querySelector('.prose') ? 9000 : 6000));
  flakes = flakes.filter((flake) => flake.y > from && flake.y < to).slice(0, wanted);
  while (flakes.length < wanted) flakes.push(newFlake(from + Math.random() * height));
}

function drawPiles() {
  if (!piles) return;
  piles.setTransform(scale, 0, 0, scale, 0, -from * scale);
  piles.clearRect(0, from, pageWidth, to - from);
  piles.fillStyle = color;
  for (const ledge of near) {
    for (let c = 0; c < ledge.height.length; c += 1) {
      for (let h = 0; h < ledge.height[c]; h += 1) drawDot(ledge, c, h);
    }
  }
}

const snap = (value: number) => Math.round(value * scale) / scale;

function drawDot({ pitch, dot, start, shift, base, pace }: Ledge, c: number, h: number) {
  const gap = (pitch - dot) / 2;
  // Fainter on running text, which is there to be read
  piles!.globalAlpha = pace < 0.7 ? 0.72 : 1;
  piles!.fillRect(snap((start + c) * pitch + gap), snap((base[c] - h) * pitch + shift + gap), snap(dot), snap(dot));
}

function eraseColumn({ pitch, start, shift, base }: Ledge, c: number, h: number) {
  const x = snap((start + c) * pitch);
  piles!.clearRect(x, snap((base[c] - h + 1) * pitch + shift), snap((start + c + 1) * pitch) - x, snap(h * pitch));
}

/* Piling up */

/** How full the page is by now, from 0 to 1 */
const fullness = (pace: number) => (still.matches ? 1 : 1 - Math.exp((-clock / 16) * pace));

/** Drop one dot on a column. It rolls to the lower side, as sand would. */
function land(ledge: Ledge, column: number) {
  const { base, height, limit } = ledge;
  let c = column;
  for (let step = 0; step < 6; step += 1) {
    if (base[c] === undefined || base[c] === NONE) return false;
    const level = base[c] - height[c];
    const side = Math.random() < 0.5 ? 1 : -1;
    const lower = [c + side, c - side].find((n) => base[n] >= 0 && base[n] - height[n] > level + 1 && height[n] < limit[n]);
    if (lower !== undefined) c = lower;
    else if (height[c] < limit[c]) break;
    else c += side;
  }
  if (!(base[c] >= 0) || height[c] >= limit[c]) return false;
  drawDot(ledge, c, height[c]);
  height[c] += 1;
  ledge.count += 1;
  return true;
}

/** Fine snow, too small to see falling, keeps every line up with the time that has passed. */
function settle(ledge: Ledge, most: number) {
  let missing = Math.min(Math.floor(ledge.room * fullness(ledge.pace) - ledge.count), Math.ceil(most));
  // Some dots find no room, so allow a few misses.
  for (let tries = missing * 4; missing > 0 && tries > 0; tries -= 1) {
    if (land(ledge, Math.floor(Math.random() * ledge.base.length))) missing -= 1;
  }
}

/* Falling */

function newFlake(y: number): Flake {
  const kind = Math.random();
  const flake: Flake = {
    x: Math.floor((Math.random() * pageWidth) / CELL),
    y,
    speed: 26 + Math.random() * 34 + (kind > 0.8 ? 16 : 0),
    kind: kind > 0.93 ? 3 : kind > 0.8 ? 2 : kind > 0.4 ? 1 : 0,
  };
  aim(flake);
  return flake;
}

/** Some flakes fall in front of the page and stop on a line; the others pass behind it. */
function aim(flake: Flake) {
  flake.ledge = undefined;
  if (Math.random() < 0.3) return;
  const x = (flake.x + 0.5) * CELL;
  const below = near.filter(({ pitch, start, base, top }) => {
    const c = Math.floor(x / pitch) - start;
    return top > flake.y && base[c] >= 0;
  });
  flake.ledge = below[Math.floor(Math.random() * below.length)];
}

function fall(seconds: number) {
  for (const flake of flakes) {
    flake.y += flake.speed * seconds;
    if (!flake.ledge && Math.random() < 0.012) flake.x += Math.random() < 0.65 ? 1 : -1;

    const { ledge } = flake;
    if (ledge) {
      const c = Math.floor(((flake.x + 0.5) * CELL) / ledge.pitch) - ledge.start;
      if (flake.y >= (ledge.base[c] - ledge.height[c]) * ledge.pitch + ledge.shift) {
        for (let i = 0; i < 2 + flake.kind; i += 1) land(ledge, c + Math.round((Math.random() - 0.5) * 3));
        Object.assign(flake, newFlake(from));
      }
    }
    if (flake.y > to || flake.x < 0 || flake.x * CELL > pageWidth) Object.assign(flake, newFlake(from));
  }
}

function drawAir() {
  if (!air) return;
  air.setTransform(scale, 0, 0, scale, 0, -from * scale);
  air.clearRect(0, from, pageWidth, to - from);
  air.fillStyle = color;
  air.font = '500 13px "IBM Plex Mono", ui-monospace, monospace';
  air.textAlign = 'center';
  air.textBaseline = 'middle';
  const { left: railLeft = 0, right: railRight = 0, top: railTop = 0, bottom: railBottom = 0 } = rail?.getBoundingClientRect() ?? {};
  for (const { x, y, kind } of flakes) {
    const row = Math.floor(y / CELL);
    const seen = y - window.scrollY;
    if (x * CELL > railLeft - CELL && x * CELL < railRight && seen > railTop && seen < railBottom) continue;
    if (solid[row * solidWidth + x] || (kind === 3 && solid[(row + 1) * solidWidth + x])) continue;
    const left = (x + 0.5) * CELL;
    const top = (row + 0.5) * CELL;
    if (kind === 3) air.fillText('*', left, top + 2);
    else {
      const size = [1, 1.5, 2.5][kind];
      air.fillRect(snap(left - size / 2), snap(top - size / 2), size, size);
    }
  }
  for (const { x, y, life } of puffs) {
    air.globalAlpha = Math.min(1, life * 2);
    air.fillRect(snap(x), snap(y), 2, 2);
  }
  air.globalAlpha = 1;
}

/* Brushing it off with the pointer */

function brush(x: number, y: number, reach: number) {
  if (!on || !piles) return;
  for (const ledge of near) {
    if (y < ledge.top - 6 || y > ledge.bottom + 10) continue;
    const { pitch, start, shift, base, height } = ledge;
    const first = Math.max(0, Math.floor((x - reach) / pitch) - start);
    const last = Math.min(base.length - 1, Math.floor((x + reach) / pitch) - start);
    for (let c = first; c <= last; c += 1) {
      if (!height[c]) continue;
      eraseColumn(ledge, c, height[c]);
      if (!still.matches && puffs.length < 160) {
        puffs.push({
          x: (start + c) * pitch,
          y: (base[c] - height[c]) * pitch + shift,
          dx: (Math.random() - 0.5) * 50,
          dy: -20 - Math.random() * 30,
          life: 0.9,
        });
      }
      ledge.count -= height[c];
      height[c] = 0;
    }
  }
}

/* Running */

let previous = 0;

function frame(now: number) {
  requestAnimationFrame(frame);
  if (now - previous < TICK - 2) return;
  const seconds = Math.min((now - previous) / 1000, 0.1);
  previous = now;
  if (!on || !pageHeight) return;
  if (still.matches && !puffs.length) return;
  clock += seconds;
  for (const ledge of near) settle(ledge, 1 + ledge.base.length / 70);
  fall(seconds);
  for (const puff of puffs) {
    puff.dy += 190 * seconds;
    puff.x += puff.dx * seconds;
    puff.y += puff.dy * seconds;
    puff.life -= seconds;
  }
  puffs = puffs.filter(({ life }) => life > 0);
  drawAir();
}

function readColor() {
  color = getComputedStyle(layer!).color;
}

function turn(value: boolean) {
  on = value;
  root.dataset.snow = on ? 'on' : 'off';
  toggle?.setAttribute('aria-pressed', String(on));
  if (!on) {
    clock = 0;
    flakes = [];
    puffs = [];
    for (const ledge of ledges) {
      ledge.height.fill(0);
      ledge.count = 0;
    }
  }
  cover(true);
  drawAir();
}

if (layer && piles && air && probe) {
  let queued = 0;
  const queue = () => {
    window.clearTimeout(queued);
    queued = window.setTimeout(measure, 120);
  };

  try {
    on = localStorage.getItem('snow') !== 'off';
  } catch {
    // Storage is blocked: it snows.
  }
  if (toggle) {
    toggle.hidden = false;
    toggle.setAttribute('aria-pressed', String(on));
    toggle.addEventListener('click', () => {
      turn(!on);
      try {
        localStorage.setItem('snow', on ? 'on' : 'off');
      } catch {
        // Fine, just for this page then.
      }
    });
  }

  root.dataset.snow = on ? 'on' : 'off';
  readColor();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    readColor();
    drawPiles();
  });
  still.addEventListener('change', () => cover(true));
  window.addEventListener('scroll', () => cover(), { passive: true });
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') brush(event.pageX, event.pageY, 9);
  });
  window.addEventListener('pointerdown', (event) => brush(event.pageX, event.pageY, 26));
  // Late fonts change the letters, and so their ledges.
  document.fonts.addEventListener('loadingdone', () => {
    glyphs.clear();
    queue();
  });
  new ResizeObserver(queue).observe(document.body);
  document.fonts.ready.then(measure);
  requestAnimationFrame(frame);
}

export {};
