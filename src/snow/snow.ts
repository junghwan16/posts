// Snow drawn with dots and stars on a grid. It falls behind the text and piles up on the ground at the foot of the page.

/** Whatever flakes pass behind */
const TEXT =
  '.site-header a, .snow-toggle, .post-year__label, .post-list__title, .post-list__date, .post-list__description,' +
  '.reading-list__meta, .article-title, .article-meta, .article-toc, .prose > :not(pre, .code-block),' +
  '.post-nav__label, .post-nav__title, .article-footer__links a';
const BOXES = '.prose :is(pre, .code-block, blockquote, img, table), .visual, .diagram';

const CELL = 8;
const TICK = 1000 / 18;
/** How far above and below the screen the canvas reaches, so scrolling never shows its edge */
const MARGIN = 280;

interface Flake {
  /** In cells from the left */
  x: number;
  y: number;
  speed: number;
  /** 0 to 2 are dots, small to large. 3 is a star. */
  kind: number;
}

const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.querySelector<HTMLCanvasElement>('.snow canvas');
const ground = document.querySelector<HTMLCanvasElement>('.ground');
const toggle = document.querySelector<HTMLButtonElement>('.snow-toggle');
/** The table of contents stays on screen while the page scrolls, so it is looked up as it goes. */
const rail = document.querySelector<HTMLElement>('.toc-rail');
const air = canvas?.getContext('2d');
const earth = ground?.getContext('2d');

let flakes: Flake[] = [];
/** One entry per cell of the page: 1 where there is text */
let solid = new Uint8Array(0);
let solidWidth = 0;
let pageWidth = 0;
let pageHeight = 0;
/** The part of the page the canvas covers now */
let from = 0;
let to = 0;
let scale = 1;
let color = '#888';
let on = true;

const snap = (value: number) => Math.round(value * scale) / scale;

/* The ground */

/** How many dots lie on each column of the page */
let heap: number[] = [];
let clock = 0;

/** How high a column may grow. The rises and hollows show more and more as the snow gets deeper. */
function limit(column: number) {
  const x = column * CELL;
  const swell = 1.3 + 0.5 * Math.sin(x / 260 + 3.7) + 0.25 * Math.sin(x / 97 + 1) + 0.25 * Math.sin(x / 611);
  return Math.max(3, Math.round((swell * ground!.clientHeight) / 2.3 / CELL));
}

const thin = (column: number) => Math.max(1, Math.round(limit(column) * 0.2));

/** How full the ground is by now, from 0 to 1 */
const fullness = () => (still.matches ? 1 : 1 - Math.exp(-clock / 55));

function drawColumn(column: number) {
  if (!ground || !earth) return;
  const height = ground.clientHeight;
  const left = snap(column * CELL);
  earth.clearRect(left, 0, snap((column + 1) * CELL) - left, height);
  for (let row = 0; row < heap[column]; row += 1) {
    // Thick at the surface, thinning out below, like a halftone
    const size = heap[column] - row <= 2 || (column + row) % 2 === 0 ? 2.5 : 1.5;
    const gap = (CELL - size) / 2;
    earth.fillRect(snap(column * CELL + gap), snap(height - (row + 1) * CELL + gap), size, size);
  }
}

function drawGround() {
  if (!ground || !earth) return;
  ground.width = Math.round(ground.clientWidth * scale);
  ground.height = Math.round(ground.clientHeight * scale);
  earth.setTransform(scale, 0, 0, scale, 0, 0);
  earth.fillStyle = color;
  // Keep what has piled up when the window changes.
  const columns = Math.ceil(ground.clientWidth / CELL);
  heap = Array.from({ length: columns }, (_, column) => Math.min(heap[column] ?? thin(column), limit(column)));
  settle(Infinity);
  for (let column = 0; column < columns; column += 1) drawColumn(column);
}

/** Drop one dot on a column. It rolls down to the lower side, so the snow lies in soft slopes. */
function land(column: number) {
  let c = Math.min(Math.max(column, 0), heap.length - 1);
  for (let step = 0; step < 12; step += 1) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const lower = [c + side, c - side].find((n) => heap[n] < heap[c] && heap[n] < limit(n));
    if (lower === undefined) break;
    c = lower;
  }
  if (heap[c] >= limit(c)) {
    // Deep snow sinks a little somewhere, so there is always room for more.
    c = Math.floor(Math.random() * heap.length);
    if (heap[c] > thin(c)) heap[c] -= 1;
  } else {
    heap[c] += 1;
  }
  drawColumn(c);
}

/** Fine snow, too small to see falling, keeps the ground up with the time that has passed. */
function settle(most: number) {
  let missing = 0;
  for (let c = 0; c < heap.length; c += 1) missing += thin(c) + (limit(c) - thin(c)) * fullness() * 0.94 - heap[c];
  for (let i = 0; i < Math.min(missing, most); i += 1) land(Math.floor(Math.random() * heap.length));
}

/* The page */

function measure() {
  pageWidth = root.clientWidth;
  pageHeight = Math.ceil(document.body.getBoundingClientRect().height);
  scale = Math.min(window.devicePixelRatio || 1, 2);
  solidWidth = Math.ceil(pageWidth / CELL);
  solid = new Uint8Array(solidWidth * Math.ceil(pageHeight / CELL + 1));

  const range = document.createRange();
  const hide = (rects: Iterable<DOMRect>) => {
    for (const rect of rects) {
      const top = rect.top + window.scrollY;
      // Close the gap to the next line, so nothing flickers inside a paragraph.
      const bottom = rect.bottom + window.scrollY + Math.min(rect.height * 0.3, 10);
      for (let y = Math.max(0, Math.floor(top / CELL)); y * CELL < bottom; y += 1) {
        for (let x = Math.max(0, Math.floor(rect.left / CELL)); x * CELL < Math.min(rect.right, pageWidth); x += 1) {
          solid[y * solidWidth + x] = 1;
        }
      }
    }
  };
  for (const element of document.querySelectorAll(TEXT)) {
    range.selectNodeContents(element);
    hide(range.getClientRects());
  }
  hide(Array.from(document.querySelectorAll(BOXES), (element) => element.getBoundingClientRect()));

  drawGround();
  cover(true);
  drawAir();
}

/** Move the canvas to the part of the page on screen. It scrolls with the page in between. */
function cover(force = false) {
  const top = window.scrollY;
  const bottom = top + window.innerHeight;
  if (!force && (!from || top - from > 60) && (to >= pageHeight || to - bottom > 60)) return;

  from = Math.max(0, Math.floor(top - MARGIN));
  to = Math.min(pageHeight, Math.ceil(bottom + MARGIN));
  const height = Math.max(1, to - from);
  canvas!.width = Math.round(pageWidth * scale);
  canvas!.height = Math.round(height * scale);
  canvas!.style.width = `${pageWidth}px`;
  canvas!.style.height = `${height}px`;
  canvas!.style.top = `${from}px`;

  const wanted = on ? Math.round((pageWidth * height) / (document.querySelector('.prose') ? 7000 : 4600)) : 0;
  flakes = flakes.filter(({ x, y }) => x * CELL < pageWidth && y > from && y < to).slice(0, wanted);
  while (flakes.length < wanted) flakes.push(newFlake(from + Math.random() * height));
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
  };
}

function fall(seconds: number) {
  for (const flake of flakes) {
    flake.y += flake.speed * seconds;
    if (Math.random() < 0.012) flake.x += Math.random() < 0.65 ? 1 : -1;
    const landed = flake.y > surface(flake.x);
    if (landed) land(flake.x);
    if (landed || flake.y > to) Object.assign(flake, newFlake(from));
    // Blown off one side, back in on the other
    const columns = Math.ceil(pageWidth / CELL);
    flake.x = (flake.x + columns) % columns;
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
  const railBox = rail?.getBoundingClientRect();
  for (const { x, y, kind } of flakes) {
    const row = Math.floor(y / CELL);
    if (solid[row * solidWidth + x] || (kind === 3 && solid[(row + 1) * solidWidth + x])) continue;
    if (y > surface(x)) continue;
    const left = (x + 0.5) * CELL;
    const top = (row + 0.5) * CELL;
    if (railBox && left > railBox.left - CELL && left < railBox.right) {
      const seen = top - window.scrollY;
      if (seen > railBox.top - CELL && seen < railBox.bottom) continue;
    }
    if (kind === 3) {
      air.fillText('*', left, top + 2);
    } else {
      const size = [1, 1.5, 2.5][kind];
      air.fillRect(snap(left - size / 2), snap(top - size / 2), size, size);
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
  if (!on || !pageHeight || still.matches) return;
  clock += seconds;
  settle(3);
  fall(seconds);
  drawAir();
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
  if (toggle) {
    toggle.hidden = false;
    toggle.setAttribute('aria-pressed', String(on));
    canvas.parentElement?.classList.toggle('is-off', !on);
    toggle.addEventListener('click', () => {
      on = !on;
      toggle.setAttribute('aria-pressed', String(on));
      // Off, the flakes stop where they are and fade.
      canvas.parentElement?.classList.toggle('is-off', !on);
      if (on) cover(true);
      if (on) drawAir();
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
    drawAir();
  });
  window.addEventListener(
    'scroll',
    () => {
      cover();
      if (still.matches) drawAir();
    },
    { passive: true }
  );
  new ResizeObserver(queue).observe(document.body);
  document.fonts.ready.then(measure);
  requestAnimationFrame(frame);
}

export {};
