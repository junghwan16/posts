import fragment from './sky.frag.glsl?raw';
import { headerColors, skyAt } from './palette';
import { storyAt } from './story';

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const OPENING_MS = 2100;
const MAX_STARS = 12;

const root = document.documentElement;
const canvas = document.querySelector<HTMLCanvasElement>('.sky');
const header = document.querySelector<HTMLElement>('.site-header');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const darkMode = window.matchMedia('(prefers-color-scheme: dark)');

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function currentHour() {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}

let headerBackground = '';
function paintHeader() {
  const { background, text } = headerColors(skyAt(currentHour()), darkMode.matches);
  if (background === headerBackground) return;
  headerBackground = background;
  root.style.setProperty('--on-sky', text);
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = background;
  }
}

function createProgram(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'a');
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Plays the coloring-in once per visit; later pages show the finished sky at once. */
function isFirstPage() {
  try {
    if (sessionStorage.getItem('sky-opened')) return false;
    sessionStorage.setItem('sky-opened', '1');
  } catch {
    // Storage may be blocked. The opening then plays on every page.
  }
  return true;
}

function showStill(target: HTMLCanvasElement) {
  const { night } = skyAt(currentHour());
  const hour = currentHour();
  const name = night > 0.5 ? 'night' : hour > 16.5 || hour < 7 ? 'dusk' : 'day';
  target.style.backgroundImage = `url(${import.meta.env.BASE_URL.replace(/\/$/, '')}/images/sky/${name}.webp)`;
  paintHeader();
}

function start(target: HTMLCanvasElement, head: HTMLElement) {
  const gl = target.getContext('webgl', { antialias: false, powerPreference: 'low-power' });
  const program = gl && createProgram(gl);
  if (!gl || !program) return showStill(target);

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const locations = new Map<string, WebGLUniformLocation | null>();
  function set(name: string, ...value: number[]) {
    if (!locations.has(name)) locations.set(name, gl!.getUniformLocation(program!, name));
    const location = locations.get(name)!;
    if (value.length === 1) gl!.uniform1f(location, value[0]);
    else if (value.length === 2) gl!.uniform2fv(location, value);
    else if (value.length === 3) gl!.uniform3fv(location, value);
    else gl!.uniform4fv(location, value);
  }

  const stars: { x: number; y: number; born: number; seed: number }[] = [];
  const opening = !reducedMotion.matches && isFirstPage();
  const startedAt = performance.now();
  let width = 0;
  let height = 0;
  let pointer = [-999, -999];
  let poke = { x: -999, y: -999, at: -Infinity };
  let glow = 0;
  let glowTarget = 0;
  let lastFrame = 0;
  let onScreen = true;
  let lost = false;
  let frame = 0;
  let timer = 0;

  function resize() {
    width = target.clientWidth;
    height = target.clientHeight;
    const scale = Math.min(window.devicePixelRatio || 1, width < 700 ? 2 : 1.5);
    target.width = Math.round(width * scale);
    target.height = Math.round(height * scale);
    set('u_dpr', scale);
    set('u_res', width, height);
    gl!.viewport(0, 0, target.width, target.height);
    schedule();
  }

  /** Draws one frame and returns how long to rest before the next, in ms. */
  function draw(now: number) {
    const still = reducedMotion.matches;
    const hour = currentHour();
    const sky = skyAt(hour);
    const time = (now - startedAt) / 1000;
    glow = still ? 0 : glow + (glowTarget - glow) * Math.min(1, (now - lastFrame) / 140);
    lastFrame = now;
    const open = still || !opening ? 1 : clamp((now - startedAt) / OPENING_MS);
    // The header sits near the top, so it is covered about a quarter of the way in.
    if (open > 0.27) paintHeader();

    const box = head.getBoundingClientRect();
    const top = box.top + window.scrollY;
    const day = clamp((hour - 5.8) / 12.8);
    const peak = Math.max(top + box.height + 36, height * 0.42);
    const horizon = height * 0.8;

    set('u_time', still ? 1 : time);
    set('u_still', still ? 1 : 0);
    set('u_dark', darkMode.matches ? 1 : 0);
    set('u_open', open);
    set('u_top', ...sky.top);
    set('u_mid', ...sky.mid);
    set('u_low', ...sky.low);
    set('u_hillA', ...sky.hillA);
    set('u_hillB', ...sky.hillB);
    set('u_night', sky.night);
    set('u_cloud', sky.cloud);
    set(
      'u_sun',
      lerp(box.left + 24, box.right - 24, day),
      horizon - Math.sin(Math.PI * day) * Math.max(0, horizon - peak),
      sky.sun
    );
    set('u_moon', lerp(box.left, box.right, width < 700 ? 0.8 : 0.84), peak + (1 - sky.night) * 40, sky.night);
    set('u_ptr', ...pointer);
    set('u_glow', glow);
    set('u_safe', box.left - 4, top + 8, box.right + 4, top + box.height - 6);
    set(
      'u_drawn[0]',
      ...Array.from({ length: MAX_STARS }, (_, i) => {
        const star = stars[i];
        return star ? [star.x, star.y, still ? 9 : (now - star.born) / 1000, star.seed] : [0, 0, 0, 0];
      }).flat()
    );
    const story = storyAt(hour, time, width, still);
    set('u_house', story.house);
    set('u_ride', ...story.ride);
    set('u_flock', ...story.flock);
    set('u_folk', ...story.folk);
    set('u_home', ...story.home);
    set('u_poke', poke.x, poke.y, still ? 9 : Math.min(9, (now - poke.at) / 1000));
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);

    if (still) return 60_000;
    // A shooting star crosses once every 11 seconds at night (see sky.frag.glsl).
    const cycle = time % 11;
    const busy =
      open < 1 ||
      Math.abs(glow - glowTarget) > 0.02 ||
      stars.some((star) => now - star.born < 1100) ||
      now - poke.at < 1100 ||
      (sky.night > 0.01 && cycle > 3.8 && cycle < 5.8);
    // Otherwise it moves in few frames, like hand-drawn animation: more while the hill is awake.
    return busy ? 0 : story.folk[0] || story.ride[2] ? 80 : 200;
  }

  function schedule() {
    window.clearTimeout(timer);
    if (!frame) frame = window.requestAnimationFrame(render);
  }

  function render(now: number) {
    frame = 0;
    if (lost || !onScreen || document.hidden) return;
    const rest = draw(now);
    if (rest) timer = window.setTimeout(schedule, rest);
    else schedule();
  }

  window.addEventListener(
    'pointermove',
    (event) => {
      const y = event.clientY + window.scrollY;
      const inside = y < height;
      if (inside) pointer = [event.clientX, y];
      if (!inside && !glowTarget) return;
      glowTarget = inside ? 1 : 0;
      schedule();
    },
    { passive: true }
  );
  document.documentElement.addEventListener('pointerleave', () => {
    glowTarget = 0;
    schedule();
  });
  // A tap on the hill makes the sheep nearby hop. At night, a tap on the sky draws a star there.
  window.addEventListener('click', (event) => {
    const y = event.clientY + window.scrollY;
    if (y > height || (event.target instanceof Element && event.target.closest('a, button'))) return;
    if (y > height * 0.72) {
      poke = { x: event.clientX, y, at: performance.now() };
      schedule();
      return;
    }
    if (skyAt(currentHour()).night < 0.5) return;
    stars.push({ x: event.clientX, y, born: performance.now(), seed: Math.random() });
    if (stars.length > MAX_STARS) stars.shift();
    schedule();
  });

  new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    if (onScreen) schedule();
  }).observe(target);
  new ResizeObserver(resize).observe(target);
  document.addEventListener('visibilitychange', schedule);
  reducedMotion.addEventListener('change', schedule);
  darkMode.addEventListener('change', schedule);
  target.addEventListener('webglcontextlost', () => {
    lost = true;
    showStill(target);
  });
}

if (canvas && header) start(canvas, header);
