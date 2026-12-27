// Snow drawn with dots and stars on a grid. It falls behind the text and piles up on the ground at the foot of the page.
//
// It is only the background, so it never competes with the reader: it redraws nothing but the cells that change, rests
// while a picture is dragged, and keeps one canvas for as long as the window keeps its size (AGENTS.md). The canvas stays
// on the screen while the page slides over it, so it snows on at any speed of scrolling.

/** Whatever flakes pass behind */
const TEXT =
  '.site-header a, .snow-toggle, .post-year__label, .post-list__title, .post-list__date, .post-list__description,' +
  '.reading-list__meta, .article-title, .article-meta, .article-toc, .prose > :not(pre, .code-block),' +
  '.post-nav__label, .post-nav__title, .article-footer__links a';
const BOXES = '.prose :is(pre, .code-block, blockquote, img, table), .visual, .diagram';

const CELL = 8;
/** Flakes step from cell to cell a few times a second, so twelve looks a second miss nothing. */
const TICK = 1000 / 12;
interface Flake {
  /** In cells from the left */
  x: number;
  /** In pixels from the top of the screen */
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

/** How much of the page has scrolled past, and how high the canvas is */
let scroll = 0;
let height = 0;
/** One entry per cell of the whole page: 1 where there is text */
let solid = new Uint8Array(0);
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
  const seen = scroll + height > pageHeight - groundHeight;
  if (seen && !groundSeen) drawGround();
  groundSeen = seen;
}

/* The page */

/** After the page or the window has changed its size: everything about them that the snow needs to know. */
function measure() {
  if (!canvas) return;
  pageWidth = root.clientWidth;
  pageHeight = Math.ceil(document.body.getBoundingClientRect().height);
  height = canvas.parentElement!.clientHeight;
  scroll = window.scrollY;
  scale = Math.min(window.devicePixelRatio || 1, 2);
  columns = Math.ceil(pageWidth / CELL);
  hide();
  findRail();
  shape();
  groundSeen = false;
  lookForGround();

  const [wide, tall] = [Math.round(pageWidth * scale), Math.round(height * scale)];
  if (canvas.width !== wide || canvas.height !== tall) {
    [canvas.width, canvas.height] = [wide, tall];
    canvas.style.width = `${pageWidth}px`;
    canvas.style.height = `${height}px`;
  }
  const wanted = Math.round((pageWidth * height) / (document.querySelector('.prose') ? 7000 : 4600));
  flakes = flakes.filter(({ x, y }) => x < columns && y < height).slice(0, wanted);
  while (flakes.length < wanted) flakes.push(newFlake(Math.random() * height));
  drawAll();
}

/** Marks the cells of the page that hold text. All reading, no writing, so the page is laid out at most once. */
function hide() {
  const rows = Math.ceil(pageHeight / CELL) + 1;
  if (solid.length === columns * rows) solid.fill(0);
  else solid = new Uint8Array(columns * rows);
  const range = document.createRange();
  const mark = (rect: DOMRect) => {
    const top = rect.top + scroll;
    // Close the gap to the next line, so nothing flickers inside a paragraph.
    const bottom = Math.min(rect.bottom + scroll + Math.min(rect.height * 0.3, 10), rows * CELL);
    const [first, last] = [Math.max(0, Math.floor(rect.left / CELL)), Math.min(columns, Math.ceil(rect.right / CELL))];
    for (let y = Math.max(0, Math.floor(top / CELL)); y * CELL < bottom; y += 1) {
      if (last > first) solid.fill(1, y * columns + first, y * columns + last);
    }
  };
  for (const element of document.querySelectorAll(BOXES)) mark(element.getBoundingClientRect());
  for (const element of document.querySelectorAll(TEXT)) {
    range.selectNodeContents(element);
    for (const rect of range.getClientRects()) mark(rect);
  }
}

function findRail() {
  railBox = rail?.offsetWidth ? rail.getBoundingClientRect() : undefined;
}

/* Falling */

/** Where the snow on the ground begins, from the top of the screen */
const surface = (column: number) => pageHeight - (heap[column] ?? 0) * CELL - scroll;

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
  const [left, top] = [(column + 0.5) * CELL, (row + 0.5) * CELL];
  const behind = (y: number) => solid[Math.floor((y + scroll) / CELL) * columns + column];
  if (kind === 3 ? behind(top - CELL / 2) || behind(top + CELL / 2) : behind(top)) return false;
  if (groundSeen && top > surface(column)) return false;
  if (!railBox) return true;
  return left < railBox.left - CELL || left > railBox.right || top < railBox.top - CELL || top > railBox.bottom;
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
  for (const flake of flakes) drawFlake(flake, flake.x, Math.floor(flake.y / CELL));
}

/** Moves every flake on, and gives back the ones that have reached another cell. */
function fall(seconds: number) {
  const moved: Flake[] = [];
  for (const flake of flakes) {
    const [x, row] = [flake.x, Math.floor(flake.y / CELL)];
    const above = flake.y <= surface(flake.x);
    flake.y += flake.speed * seconds;
    if (Math.random() < 0.018) flake.x += Math.random() < 0.65 ? 1 : -1;
    // Blown off one side, back in on the other
    flake.x = (flake.x + columns) % columns;
    // Only what falls onto the ground lands. What the page has slid over falls on out of sight.
    const landed = groundSeen && above && flake.y > surface(flake.x);
    if (landed) land(flake.x);
    if (landed || flake.y > height) {
      const { column, row } = flake;
      Object.assign(flake, newFlake(0), { column, row });
    } else if (flake.x === x && Math.floor(flake.y / CELL) === row) continue;
    moved.push(flake);
  }
  return moved;
}

/** First all the old cells, then the new ones, so no flake wipes out another. */
function redraw(moved: Flake[]) {
  for (const { column, row } of moved) if (column >= 0) air!.clearRect(column * CELL, row * CELL, CELL, CELL);
  for (const flake of moved) drawFlake(flake, flake.x, Math.floor(flake.y / CELL));
}

/* Running */

let timer = 0;
let previous = 0;
/** The page has scrolled since the last look. */
let stirred = false;
/** A picture is being dragged. */
let dragging = false;

function tick() {
  window.clearTimeout(timer);
  timer = 0;
  if (!on || document.hidden) return;
  const now = performance.now();
  const seconds = Math.min((now - previous) / 1000, 0.1);
  previous = now;
  clock += seconds;
  // Dragging a picture comes first. The snow waits, where it is.
  if (!dragging) {
    if (stirred) {
      scroll = window.scrollY;
      lookForGround();
      if (rail) findRail();
    }
    if (!still.matches && groundSeen) settle(4);
    const moved = still.matches ? [] : fall(seconds);
    if (stirred) drawAll();
    else redraw(moved);
    stirred = false;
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
        stirred = true;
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
      stirred = true;
      // Browsers may hold back timers while the page scrolls, so scrolling itself keeps the snow going.
      if (performance.now() - previous >= TICK) tick();
      else run();
    },
    quiet
  );
  window.addEventListener('pointerdown', ({ target }) => (dragging = target instanceof Element && !!target.closest('.visual')), quiet);
  for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => (dragging = false), quiet);
  document.addEventListener('visibilitychange', run);
  // Once the page itself is done. This also gives the first measurement.
  document.fonts.ready.then(() => {
    const sizes = new ResizeObserver(queue);
    sizes.observe(document.body);
    sizes.observe(canvas.parentElement!);
    run();
  });
}

export {};
