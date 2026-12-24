// The ground at the foot of every page: a snowfield of dots with a village drawn in characters.

const CELL = 8;
/** Characters are one cell wide and two cells tall. */
const FONT = '500 13.333px "IBM Plex Mono", ui-monospace, monospace';
const ROW = CELL * 2;

const TREE = [
  String.raw`   .   `,
  String.raw`  /_\  `,
  String.raw`  /_\  `,
  String.raw` /___\ `,
  String.raw`   |   `,
];
const TALL_TREE = [
  String.raw`    .    `,
  String.raw`   / \   `,
  String.raw`  /_ _\  `,
  String.raw`   / \   `,
  String.raw`  /   \  `,
  String.raw` /_   _\ `,
  String.raw`  /   \  `,
  String.raw` /_____\ `,
  String.raw`    |    `,
];
const HOUSE = [
  String.raw`          _    `,
  String.raw`   ______| |__ `,
  String.raw`  /           \ `,
  String.raw` /_____________\ `,
  String.raw`  |  _    _  | `,
  String.raw`  | [#]  | | | `,
  String.raw`  |______|_|_| `,
];
const CHIMNEY = 10;
const SHEEP = [[' ,@@@,_', '(@@@@)"', ' /  \\ '], [' ,@@@,_', '(@@@@)"', '  ||  ']];
const SHEPHERD = [[' o |', '/|\\|', '/ \\|'], [' o |', '/|\\|', ' | |']];

const canvas = document.querySelector<HTMLCanvasElement>('.village');
const context = canvas?.getContext('2d');
const still = matchMedia('(prefers-reduced-motion: reduce)');

if (canvas && context) {
  const root = document.documentElement;
  let width = 0;
  let height = 0;
  let ink = '#888';
  let light = '#c98a2b';
  let step = 0;
  let timer = 0;
  let visible = false;

  const far = (x: number) => 92 + 22 * Math.sin(x / 210 + 0.6) + 12 * Math.sin(x / 83 + 2);
  const near = (x: number) => 52 + 20 * Math.sin(x / 260 + 3.7) + 8 * Math.sin(x / 97 + 1);
  /** Heights are kept to whole cells, so the slopes come out in steps. */
  const level = (rise: number) => height - Math.round(rise / CELL) * CELL;

  const dot = (x: number, y: number, size: number) => {
    context.fillRect(x + (CELL - size) / 2, y + (CELL - size) / 2, size, size);
  };

  function field(rise: (x: number) => number, size: number, sparse: boolean) {
    for (let x = 0; x < width; x += CELL) {
      const top = level(rise(x));
      context!.clearRect(x, top, CELL, height - top);
      for (let y = top, row = 0; y < height; y += CELL, row += 1) {
        const column = x / CELL;
        // Thick at the surface, thinning out below, like a halftone
        const dense = row < 2 || (column + row) % 2 === 0;
        if (sparse && !dense) continue;
        dot(x, y, dense ? size : size * 0.6);
      }
    }
  }

  /** Draw a figure standing on the ground, with a cap of snow wherever its top is open to the sky. */
  function stand(art: string[], x: number, rise: (x: number) => number, snowy = true) {
    const wide = Math.max(...art.map((line) => line.length));
    const left = Math.round(x / CELL) * CELL;
    const foot = level(rise(left + (wide * CELL) / 2)) + CELL;
    const top = foot - art.length * ROW;
    art.forEach((line, r) => {
      // Hide what stands behind, but keep the snow underfoot.
      const begin = left + (line.length - line.trimStart().length) * CELL;
      const above = Math.min(top + (r + 1) * ROW, foot - CELL);
      if (line.trim() && above > top + r * ROW) {
        context!.clearRect(begin, top + r * ROW, line.trim().length * CELL, above - top - r * ROW);
      }
      [...line].forEach((char, c) => {
        if (char === ' ') return;
        context!.fillStyle = char === '#' ? light : ink;
        context!.fillText(char, left + c * CELL, top + r * ROW + ROW - 4);
        context!.fillStyle = ink;
        const open = art.slice(0, r).every((higher) => (higher[c] ?? ' ') === ' ');
        if (!snowy || !open || r === art.length - 1) return;
        const roof = top + r * ROW + (char === '_' ? 10 : char === '.' ? 6 : 0);
        for (let i = 0; i < 2; i += 1) context!.fillRect(left + c * CELL + 1 + i * 4, roof - 1, 2.5, 2.5);
        if (c % 3) context!.fillRect(left + c * CELL + 3, roof - 5, 2, 2);
      });
    });
    return { left, top };
  }

  function draw() {
    context!.clearRect(0, 0, width, height);
    context!.font = FONT;
    context!.fillStyle = ink;
    const wide = width >= 700;

    context!.globalAlpha = 0.45;
    field(far, 1.5, true);
    for (const at of wide ? [0.1, 0.36, 0.41, 0.93] : [0.42, 0.9]) stand(TREE, width * at, (x) => far(x) - 4);
    context!.globalAlpha = 1;

    context!.fillStyle = ink;
    field(near, 2.5, false);
    for (const at of wide ? [0.045, 0.16, 0.87] : [0.04]) stand(TALL_TREE, width * at, near);
    for (const at of wide ? [0.115, 0.6, 0.82] : [0.27]) stand(TREE, width * at, near);

    const house = stand(HOUSE, width * (wide ? 0.68 : 0.55), near);
    for (let i = 0; i < 5; i += 1) {
      const age = (step / 5 + i) % 5;
      context!.globalAlpha = 1 - age / 5.5;
      const sway = Math.round(Math.sin(age * 1.3 + i) * 1.2);
      context!.fillText('.oO( '[Math.floor(age)], house.left + (CHIMNEY + sway + age * 0.7) * CELL, house.top - age * 13);
    }
    context!.globalAlpha = 1;

    // The flock comes home over and over, then rests out of sight for a while.
    const path = width + 420;
    const lead = ((step * CELL) / 3) % (path * 1.25) - 60;
    const walk = Math.floor(step / 3);
    stand(SHEPHERD[walk % 2], Math.floor(lead / CELL) * CELL, near, false);
    [72, 144, 208].forEach((behind, i) => {
      const x = Math.floor((lead - behind) / CELL) * CELL;
      stand(SHEEP[(walk + i) % 2], x, near, false);
    });
  }

  function fit() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas!.clientWidth;
    height = canvas!.clientHeight;
    canvas!.width = Math.round(width * ratio);
    canvas!.height = Math.round(height * ratio);
    context!.setTransform(ratio, 0, 0, ratio, 0, 0);
    const style = getComputedStyle(canvas!);
    ink = style.color;
    light = style.getPropertyValue('--window').trim() || light;
    draw();
  }

  function run() {
    window.clearInterval(timer);
    if (!visible || still.matches) return;
    timer = window.setInterval(() => {
      if (document.hidden || root.dataset.snow === 'off') return;
      step += 1;
      draw();
    }, 110);
  }

  // Start with the flock already on its way.
  step = Math.round(((canvas.clientWidth * 0.45 + 60) * 3) / CELL);
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  }).observe(canvas);
  still.addEventListener('change', run);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', fit);
  document.fonts.load(FONT).then(fit);
}

export {};
