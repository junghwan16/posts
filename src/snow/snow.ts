// Snow drawn with dots and stars on a grid. It falls behind the text and piles up on the ground at the foot of the page.
//
// It is only the background, so it never competes with the reader: it rests while the page scrolls or a finger is down,
// redraws nothing but the cells that change, and keeps one canvas for as long as the window keeps its width (AGENTS.md).

/** Whatever flakes pass behind */
const TEXT =
  '.site-header a, .snow-toggle, .post-year__label, .post-list__title, .post-list__date, .post-list__description,' +
  '.reading-list__meta, .article-title, .article-meta, .article-toc, .prose > :not(pre, .code-block),' +
  '.post-nav__label, .post-nav__title, .article-footer__links a';
const BOXES = '.prose :is(pre, .code-block, blockquote, img, table), .visual, .diagram';

const CELL = 8;
/** Flakes step from cell to cell a few times a second, so twelve looks a second miss nothing. */
const TICK = 1000 / 12;
/** How far above and below the screen the canvas reaches */
const MARGIN = 120;
/** How long the page has to hold still before it snows again */
const CALM = 160;

interface Flake {
  /** In cells from the left */
  x: number;
  y: number;
  speed: number;
  /** 0 to 2 are dots, small to large. 3 is a star. */
  kind: number;
  /** The cell it was last drawn in, if any */
  column: number;
  row: number;
}

const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.querySelector<HTMLCanvasElement>('.snow canvas');
const ground = document.querySelector<HTMLCanvasElement>('.ground');
const toggle = document.querySelector<HTMLButtonElement>('.snow-toggle');
/** The table of contents stays on screen while the page scrolls. A phone never shows it. */
const rail = document.querySelector<HTMLElement>('.toc-rail');
const air = canvas?.getContext('2d');
const earth = ground?.getContext('2d');

let flakes: Flake[] = [];
let pageWidth = 0;
let pageHeight = 0;
let columns = 0;
let scale = 1;
let color = '#888';
let on = true;

/** The part of the page the canvas covers now, in pixels from the top */
let from = 0;
let height = 0;
/** One entry per cell of the canvas: 1 where there is text */
let solid = new Uint8Array(0);
let things: { element: Element; text: boolean }[] = [];
let railBox: DOMRect | undefined;

const snap = (value: number) => Math.round(value * scale) / scale;

/* The ground */

/** How many dots lie on each column of the page, how many lie there at first, and how many it takes */
let heap: number[] = [];
let thin: number[] = [];
let limit: number[] = [];
let groundHeight = 0;
let groundSeen = false;
let clock = 0;

/** How high a column may grow. The rises and hollows show more and more as the snow gets deeper. */
function shape() {
  groundHeight = ground!.clientHeight;
  limit = Array.from({ length: Math.ceil(ground!.clientWidth / CELL) }, (_, column) => {
    const x = column * CELL;
    const swell = 1.3 + 0.5 * Math.sin(x / 260 + 3.7) + 0.25 * Math.sin(x / 97 + 1) + 0.25 * Math.sin(x / 611);
    return Math.max(3, Math.round((swell * groundHeight) / 2.3 / CELL));
  });
  thin = limit.map((most) => Math.max(1, Math.round(most * 0.2)));
}

/** How full the ground is by now, from 0 to 1 */
const fullness = () => (still.matches ? 1 : 1 - Math.exp(-clock / 55));

function drawColumn(column: number) {
  if (!earth) return;
  const left = snap(column * CELL);
  earth.clearRect(left, 0, snap((column + 1) * CELL) - left, groundHeight);
  for (let row = 0; row < heap[column]; row += 1) {
    // Thick at the surface, thinning out below, like a halftone
    const size = heap[column] - row <= 2 || (column + row) % 2 === 0 ? 2.5 : 1.5;
    const gap = (CELL - size) / 2;
    earth.fillRect(snap(column * CELL + gap), snap(groundHeight - (row + 1) * CELL + gap), size, size);
  }
}

function drawGround() {
  if (!ground || !earth) return;
  const [wide, tall] = [Math.round(ground.clientWidth * scale), Math.round(groundHeight * scale)];
  if (ground.width !== wide || ground.height !== tall) [ground.width, ground.height] = [wide, tall];
  earth.setTransform(scale, 0, 0, scale, 0, 0);
  earth.fillStyle = color;
  // Keep what has piled up when the window changes.
  heap = limit.map((most, column) => Math.min(heap[column] ?? thin[column], most));
  settle(Infinity, false);
  for (let column = 0; column < heap.length; column += 1) drawColumn(column);
}

/** Drop one dot on a column. It rolls down to the lower side, so the snow lies in soft slopes. */
function land(column: number, show = true) {
  let c = Math.min(Math.max(column, 0), heap.length - 1);
  for (let step = 0; step < 12; step += 1) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const lower = [c + side, c - side].find((n) => heap[n] < heap[c] && heap[n] < limit[n]);
    if (lower === undefined) break;
    c = lower;
  }
  if (heap[c] >= limit[c]) {
    // Deep snow sinks a little somewhere, so there is always room for more.
    c = Math.floor(Math.random() * heap.length);
    if (heap[c] > thin[c]) heap[c] -= 1;
  } else {
    heap[c] += 1;
  }
  if (show) drawColumn(c);
}

/** Fine snow, too small to see falling, keeps the ground up with the time that has passed. */
function settle(most: number, show = true) {
  let missing = 0;
  for (let c = 0; c < heap.length; c += 1) missing += thin[c] + (limit[c] - thin[c]) * fullness() * 0.94 - heap[c];
  for (let i = 0; i < Math.min(missing, most); i += 1) land(Math.floor(Math.random() * heap.length), show);
}

/** Out of sight the ground is left alone. On the way back in it catches up with the time at once. */
function lookForGround() {
  const seen = from + height > pageHeight - groundHeight;
  if (seen && !groundSeen) drawGround();
  groundSeen = seen;
}

/* The page */

/** After the page has changed its size: everything about it that the snow needs to know. */
function measure() {
  things = [
    ...Array.from(document.querySelectorAll(TEXT), (element) => ({ element, text: true })),
    ...Array.from(document.querySelectorAll(BOXES), (element) => ({ element, text: false })),
  ];
  pageWidth = root.clientWidth;
  pageHeight = Math.ceil(document.body.getBoundingClientRect().height);
  scale = Math.min(window.devicePixelRatio || 1, 2);
  columns = Math.ceil(pageWidth / CELL);
  shape();
  groundSeen = false;
  cover(true);
}

/** Bring the canvas to the part of the page on screen, unless it is still there. */
function cover(force = false) {
  if (!canvas || !air) return;
  const top = window.scrollY;
  const bottom = top + window.innerHeight;
  const reaches = (from === 0 || top - from > 0) && (from + height >= pageHeight || from + height - bottom > 0);
  if (!force && reaches) return;

  const away = bottom < from || top > from + height;
  // The bars of a phone come and go. The canvas only ever grows, so that costs nothing.
  const tall = Math.min(pageHeight, Math.ceil((window.innerHeight + 2 * MARGIN) / CELL) * CELL);
  const [wide, deep] = [Math.round(pageWidth * scale), Math.round(Math.max(tall, Math.min(height, pageHeight)) * scale)];
  if (canvas.width !== wide || canvas.height < deep || canvas.height > deep * 1.5) {
    canvas.width = wide;
    canvas.height = deep;
    canvas.style.width = `${pageWidth}px`;
    canvas.style.height = `${deep / scale}px`;
  }
  height = canvas.height / scale;
  // A whole number of cells, so flakes stay where they are when the canvas moves under them.
  from = Math.max(0, Math.min(Math.floor((top - MARGIN) / CELL) * CELL, Math.floor((pageHeight - height) / CELL) * CELL));
  canvas.style.transform = `translateY(${from}px)`;
  hide();
  lookForGround();

  const wanted = Math.round((pageWidth * height) / (document.querySelector('.prose') ? 7000 : 4600));
  flakes = flakes.filter(({ x, y }) => x < columns && y > from && y < from + height).slice(0, wanted);
  while (flakes.length < wanted) flakes.push(newFlake(from + Math.random() * height));
  drawAll();
  // Where there was none a moment ago, the snow fades in.
  if (away && !still.matches) canvas.animate?.({ opacity: [0, 1] }, { duration: 400, easing: 'ease-out' });
}

/** Marks the cells of the canvas that hold text. All reading, no writing, so the page is laid out at most once. */
function hide() {
  const rows = Math.ceil(height / CELL) + 1;
  if (solid.length === columns * rows) solid.fill(0);
  else solid = new Uint8Array(columns * rows);
  const shift = window.scrollY - from;
  const range = document.createRange();
  const mark = (rect: DOMRect) => {
    const top = rect.top + shift;
    // Close the gap to the next line, so nothing flickers inside a paragraph.
    const bottom = Math.min(rect.bottom + shift + Math.min(rect.height * 0.3, 10), rows * CELL);
    const [first, last] = [Math.max(0, Math.floor(rect.left / CELL)), Math.min(columns, Math.ceil(rect.right / CELL))];
    for (let y = Math.max(0, Math.floor(top / CELL)); y * CELL < bottom; y += 1) {
      if (last > first) solid.fill(1, y * columns + first, y * columns + last);
    }
  };
  for (const { element, text } of things) {
    const box = element.getBoundingClientRect();
    if (box.bottom + shift < -CELL || box.top + shift > height) continue;
    if (!text) {
      mark(box);
      continue;
    }
    range.selectNodeContents(element);
    for (const rect of range.getClientRects()) mark(rect);
  }
  findRail();
}

function findRail() {
  railBox = rail?.offsetWidth ? rail.getBoundingClientRect() : undefined;
}

/* Falling */

const surface = (column: number) => pageHeight - (heap[column] ?? 0) * CELL;

function newFlake(y: number): Flake {
  const kind = Math.random();
  return {
    x: Math.floor((Math.random() * pageWidth) / CELL),
    y,
    speed: 26 + Math.random() * 34 + (kind > 0.8 ? 16 : 0),
    kind: kind > 0.94 ? 3 : kind > 0.8 ? 2 : kind > 0.4 ? 1 : 0,
    column: -1,
    row: -1,
  };
}

/** Whether a flake shows in a cell of the canvas, or passes behind something. */
function shows(column: number, row: number, kind: number) {
  if (solid[row * columns + column] || (kind === 3 && solid[(row + 1) * columns + column])) return false;
  if (groundSeen && from + row * CELL > surface(column)) return false;
  if (railBox) {
    const [left, top] = [(column + 0.5) * CELL, (row + 0.5) * CELL + from - window.scrollY];
    if (left > railBox.left - CELL && left < railBox.right && top > railBox.top - CELL && top < railBox.bottom) return false;
  }
  return true;
}

function drawFlake(flake: Flake, column: number, row: number) {
  const { kind } = flake;
  if (!air || !shows(column, row, kind)) {
    flake.column = -1;
    return;
  }
  [flake.column, flake.row] = [column, row];
  const [left, top] = [(column + 0.5) * CELL, (row + 0.5) * CELL];
  if (kind < 3) {
    const size = [1, 1.5, 2.5][kind];
    air.fillRect(snap(left - size / 2), snap(top - size / 2), size, size);
    return;
  }
  // Six arms
  air.beginPath();
  for (const [x, y] of [[0, 3], [2.6, 1.5], [2.6, -1.5]]) {
    air.moveTo(left - x, top - y);
    air.lineTo(left + x, top + y);
  }
  air.stroke();
}

function drawAll() {
  if (!air) return;
  air.setTransform(scale, 0, 0, scale, 0, 0);
  air.clearRect(0, 0, pageWidth, height);
  air.fillStyle = color;
  air.strokeStyle = color;
  air.lineWidth = 1;
  for (const flake of flakes) drawFlake(flake, flake.x, Math.floor((flake.y - from) / CELL));
}

/** Moves every flake on, and draws the ones that have reached another cell. */
function fall(seconds: number) {
  const moved: Flake[] = [];
  for (const flake of flakes) {
    const [x, row] = [flake.x, Math.floor((flake.y - from) / CELL)];
    flake.y += flake.speed * seconds;
    if (Math.random() < 0.018) flake.x += Math.random() < 0.65 ? 1 : -1;
    // Blown off one side, back in on the other
    flake.x = (flake.x + columns) % columns;
    const landed = groundSeen && flake.y > surface(flake.x);
    if (landed) land(flake.x);
    if (landed || flake.y > from + height) {
      const { column, row } = flake;
      Object.assign(flake, newFlake(from), { column, row });
    } else if (flake.x === x && Math.floor((flake.y - from) / CELL) === row) continue;
    moved.push(flake);
  }
  // First all the old cells, then the new ones, so no flake wipes out another.
  for (const { column, row } of moved) if (column >= 0) air!.clearRect(column * CELL, row * CELL, CELL, CELL);
  for (const flake of moved) drawFlake(flake, flake.x, Math.floor((flake.y - from) / CELL));
}

/* Running */

let timer = 0;
let previous = 0;
let scrolled = -CALM;
/** The page has scrolled since the last look. */
let stirred = false;
let touched = false;

function tick() {
  timer = 0;
  if (!on || document.hidden) return;
  const now = performance.now();
  const seconds = Math.min((now - previous) / 1000, 0.1);
  previous = now;
  clock += seconds;
  // Scrolling and dragging come first. The snow waits, where it is.
  if (!touched && now - scrolled > CALM) {
    if (stirred) {
      stirred = false;
      cover();
      if (rail) findRail();
    }
    if (!still.matches) {
      if (groundSeen) settle(4);
      fall(seconds);
    }
  }
  if (!still.matches || stirred) run();
}

function run() {
  if (!timer) timer = window.setTimeout(tick, TICK);
}

function readColor() {
  color = getComputedStyle(ground!).color;
}

if (canvas && ground && air && earth) {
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
  canvas.parentElement?.classList.toggle('is-off', !on);
  if (toggle) {
    toggle.hidden = false;
    toggle.setAttribute('aria-pressed', String(on));
    toggle.addEventListener('click', () => {
      on = !on;
      toggle.setAttribute('aria-pressed', String(on));
      // Off, the flakes stop where they are and fade.
      canvas.parentElement?.classList.toggle('is-off', !on);
      if (on) {
        cover();
        run();
      }
      try {
        localStorage.setItem('snow', on ? 'on' : 'off');
      } catch {
        // Fine, just for this page then.
      }
    });
  }

  readColor();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    readColor();
    drawGround();
    drawAll();
  });
  const quiet = { passive: true } as const;
  window.addEventListener(
    'scroll',
    () => {
      scrolled = performance.now();
      stirred = true;
      if (still.matches) run();
    },
    quiet
  );
  window.addEventListener('pointerdown', () => (touched = true), quiet);
  for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => (touched = false), quiet);
  document.addEventListener('visibilitychange', run);
  // Once the page itself is done. This also gives the first measurement.
  document.fonts.ready.then(() => {
    new ResizeObserver(queue).observe(document.body);
    run();
  });
}

export {};
