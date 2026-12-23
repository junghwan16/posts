import backdropSource from './backdrop.glsl?raw';
import commonSource from './common.glsl?raw';
import { headerColors, skyAt } from './palette';
import sceneSource from './scene.glsl?raw';
import { storyAt } from './story';

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const OPENING_MS = 2100;
const MAX_DRAWN = 12;
const FRAME_MS = 1000 / 30;
const LAYERS = 3;
// Canvas pixels per CSS px, sharpest first. It steps down where frames come slowly.
const DENSITIES = [2, 1.5, 1.15, 0.85];
const MAX_PIXELS = 3_200_000;
const SLOW_MS = 46;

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

function createProgram(gl: WebGLRenderingContext, fragment: string) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, commonSource + fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'a');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  const locations = new Map<string, WebGLUniformLocation | null>();
  function set(name: string, ...value: number[]) {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
    const location = locations.get(name)!;
    if (value.length === 1) gl.uniform1f(location, value[0]);
    else if (value.length === 2) gl.uniform2fv(location, value);
    else if (value.length === 3) gl.uniform3fv(location, value);
    else gl.uniform4fv(location, value);
  }
  return { use: () => gl.useProgram(program), set };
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

function savedDensity() {
  try {
    return Math.min(DENSITIES.length - 1, Number(sessionStorage.getItem('sky-density')) || 0);
  } catch {
    return 0;
  }
}
function saveDensity(step: number) {
  try {
    sessionStorage.setItem('sky-density', String(step));
  } catch {
    // The next page then finds out again.
  }
}

function showStill(target: HTMLCanvasElement) {
  const { night } = skyAt(currentHour());
  const hour = currentHour();
  const name = night > 0.5 ? 'night' : hour > 16.5 || hour < 7 ? 'dusk' : 'day';
  const file = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/images/sky/${name}`;
  target.style.backgroundImage = `url(${file}.webp)`;
  // Sharper, for browsers that can read it. Others ignore this line.
  target.style.backgroundImage = `image-set(url(${file}.avif) type("image/avif"), url(${file}.webp) type("image/webp"))`;
  paintHeader();
}

function start(target: HTMLCanvasElement, head: HTMLElement) {
  const gl = target.getContext('webgl', { antialias: false, powerPreference: 'low-power' })!;
  const backdrop = gl && createProgram(gl, backdropSource);
  const scene = gl && createProgram(gl, sceneSource);
  if (!backdrop || !scene) return showStill(target);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // The backdrop is painted here once, and again only when the light has changed.
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

  const drawn: { x: number; y: number; born: number; seed: number }[] = [];
  const opening = !reducedMotion.matches && isFirstPage();
  const startedAt = performance.now();
  let width = 0;
  let height = 0;
  let scale = 1;
  let density = savedDensity();
  let frames = 0;
  let slowFrames = 0;
  let paceTime = 0;
  let paused = true;
  let painted = '';
  let pointer = [-999, -999];
  let poke = { x: -999, y: -999, at: -Infinity };
  let glow = 0;
  let glowTarget = 0;
  let shift = 0;
  let shiftTarget = 0;
  let lastFrame = 0;
  let onScreen = true;
  let lost = false;
  let frame = 0;
  let timer = 0;

  function resize() {
    width = target.clientWidth;
    height = target.clientHeight;
    scale = Math.min(
      window.devicePixelRatio || 1,
      DENSITIES[density],
      Math.sqrt(MAX_PIXELS / (width * height)),
      maxTexture / width,
      maxTexture / (height * LAYERS)
    );
    target.width = Math.round(width * scale);
    target.height = Math.round(height * scale);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, target.width, target.height * LAYERS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    painted = '';
    schedule();
  }

  /** Draws fewer pixels from now on if most frames of the last second and a half were late. */
  function keepPace(gap: number) {
    frames++;
    if (gap > SLOW_MS) slowFrames++;
    paceTime += gap;
    if (paceTime < 1500 || frames < 4) return;
    // Densities above the screen's own change nothing, so they are skipped.
    const lower = DENSITIES.findIndex((value, step) => step > density && value < scale - 0.05);
    if (slowFrames > frames * 0.6 && lower > 0) {
      density = lower;
      saveDensity(density);
      resize();
    }
    paceTime = frames = slowFrames = 0;
  }

  function draw(now: number) {
    const still = reducedMotion.matches;
    const hour = currentHour();
    const sky = skyAt(hour);
    const time = still ? 1 : (now - startedAt) / 1000;
    const ease = Math.min(1, (now - lastFrame) / 140);
    glow = still ? 0 : lerp(glow, glowTarget, ease);
    shift = still ? 0 : lerp(shift, shiftTarget, ease * 0.4);
    lastFrame = now;
    const open = still || !opening ? 1 : clamp((now - startedAt) / OPENING_MS);
    // The header sits near the top, so it is covered about a quarter of the way in.
    if (open > 0.27) paintHeader();

    const box = head.getBoundingClientRect();
    const top = box.top + window.scrollY;
    const story = storyAt(hour, time, width, height, still);

    function setShared({ use, set }: NonNullable<typeof scene>) {
      use();
      set('u_res', width, height);
      set('u_dpr', scale);
      set('u_top', ...sky.top);
      set('u_mid', ...sky.mid);
      set('u_low', ...sky.low);
      set('u_hillA', ...sky.hillA);
      set('u_hillB', ...sky.hillB);
      set('u_night', sky.night);
      set('u_safe', box.left - 4, top + 8, box.right + 4, top + box.height - 6);
      set('u_scale', story.scale);
      set('u_place', ...story.place);
      set('u_spread', story.spread);
    }

    // The colors move slowly enough that repainting every two minutes of the day is unnoticeable.
    const light = `${Math.round(hour * 30)} ${box.left} ${top}`;
    if (light !== painted) {
      painted = light;
      setShared(backdrop!);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      for (let layer = 0; layer < LAYERS; layer++) {
        gl.viewport(0, layer * target.height, target.width, target.height);
        backdrop!.set('u_layer', layer);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    const day = clamp((hour - 5.8) / 12.8);
    const peak = Math.max(top + box.height + 42, height * 0.3);
    const horizon = height * 0.72;
    setShared(scene!);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, target.width, target.height);
    const { set } = scene!;
    set('u_time', time);
    set('u_still', still ? 1 : 0);
    set('u_dark', darkMode.matches ? 1 : 0);
    set('u_open', open);
    set('u_cloud', sky.cloud);
    set(
      'u_sun',
      lerp(box.left + 24, box.right - 24, day),
      horizon - Math.sin(Math.PI * day) * (horizon - peak),
      sky.sun
    );
    set('u_moon', lerp(box.left, box.right, width < 700 ? 0.8 : 0.84), peak + (1 - sky.night) * 40, sky.night);
    set('u_ptr', ...pointer);
    set('u_glow', glow);
    set('u_shift', shift);
    set(
      'u_drawn[0]',
      ...Array.from({ length: MAX_DRAWN }, (_, i) => {
        const mark = drawn[i];
        return mark ? [mark.x, mark.y, still ? 9 : (now - mark.born) / 1000, mark.seed] : [0, 0, 0, 0];
      }).flat()
    );
    set('u_poke', poke.x, poke.y, still ? 9 : Math.min(9, (now - poke.at) / 1000));
    set('u_rideA', ...story.rideA);
    set('u_rideB', ...story.rideB);
    set('u_flock', ...story.flock);
    set('u_folk', ...story.folk);
    set('u_lamps', ...story.lamps);
    set('u_smoke', ...story.smoke);
    set('u_train', ...story.train);
    set('u_birds', ...story.birds);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function schedule() {
    window.clearTimeout(timer);
    if (!frame) frame = window.requestAnimationFrame(render);
  }

  function render(now: number) {
    frame = 0;
    if (lost || !onScreen || document.hidden) {
      paused = true;
      return;
    }
    const gap = now - lastFrame;
    if (reducedMotion.matches || gap >= FRAME_MS - 4) {
      // The first frame after a pause says nothing about speed.
      if (!paused && !reducedMotion.matches) keepPace(gap);
      paused = false;
      draw(now);
    }
    // Under reduced motion the drawing stands still and only follows the clock.
    if (reducedMotion.matches) timer = window.setTimeout(schedule, 60_000);
    else schedule();
  }

  window.addEventListener(
    'pointermove',
    (event) => {
      const y = event.clientY + window.scrollY;
      const inside = y < height;
      if (inside) {
        pointer = [event.clientX, y];
        shiftTarget = (event.clientX / width) * 2 - 1;
      }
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
  // A tap on the meadow makes the sheep nearby hop. On the sky it sends up birds, or leaves a star at night.
  window.addEventListener('click', (event) => {
    const y = event.clientY + window.scrollY;
    if (y > height || (event.target instanceof Element && event.target.closest('a, button'))) return;
    if (y > height * 0.7) {
      poke = { x: event.clientX, y, at: performance.now() };
      schedule();
      return;
    }
    drawn.push({ x: event.clientX, y, born: performance.now(), seed: Math.random() });
    if (drawn.length > MAX_DRAWN) drawn.shift();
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
