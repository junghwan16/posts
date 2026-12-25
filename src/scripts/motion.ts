// How things move on this blog. The rules behind it are in AGENTS.md.

export const still = window.matchMedia('(prefers-reduced-motion: reduce)');

/** `time` is how long a spring seems to take, in seconds. `bounce` 0 lands flat. */
type Spring = { time: number; bounce: number };
type Curve = { time: number; ease: (part: number) => number };
export type How = Spring | Curve;

/** For everything that is pressed or changes by itself. Lands flat: a tap has no swing to carry on. */
export const MOVE: Spring = { time: 0.3, bounce: 0 };
/** For what was thrown, or flies in. Only something with speed may overshoot. */
export const THROW: Spring = { time: 0.36, bounce: 0.2 };
/** For the handle on its way to a finger that came down beside it. */
export const HOLD: Spring = { time: 0.12, bounce: 0 };
const easeOut = (part: number) => 1 - (1 - part) ** 3;
export const easeInOut = (part: number) => (part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2);
/** For numbers that are read. A spring would hang on the last digits. */
export const COUNT: Curve = { time: 0.3, ease: easeOut };
export const eased = (time: number, ease = easeOut): Curve => ({ time, ease });
export const evenly = (time: number): Curve => ({ time, ease: (part) => part });

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/* One clock */

const moving = new Set<(seconds: number) => void>();
const pending = new Set<() => void>();
let last = 0;
let frame = 0;
let turning = false;
/** After a late frame things carry on from where they were, rather than skip ahead. */
const LONGEST = 1 / 20;

function turn(now: number) {
  frame = 0;
  const seconds = clamp((now - last) / 1000, 0.001, LONGEST);
  last = now;
  turning = true;
  for (const step of [...moving]) if (moving.has(step)) step(seconds);
  turning = false;
  for (const write of pending) write();
  pending.clear();
  if (moving.size) frame ||= requestAnimationFrame(turn);
}

function begin(step: (seconds: number) => void) {
  moving.add(step);
  if (frame || turning) return;
  last = performance.now();
  frame = requestAnimationFrame(turn);
}

/** Several values that end up in one style write it once a frame, after all of them have moved. */
export const together = (write: () => void) => () => {
  if (turning) pending.add(write);
  else write();
};

/** Where a move is and how fast it goes, at any time. Worked out exactly, so it does not depend on the frame rate. */
export function pathOf(from: number, to: number, how: How, velocity = 0) {
  if ('ease' in how) {
    const at = (t: number) => from + (to - from) * how.ease(clamp(t / how.time, 0, 1));
    return { at, speed: (t: number) => (at(t + 0.001) - at(t - 0.001)) / 0.002, over: (t: number) => t >= how.time };
  }
  const pull = (2 * Math.PI) / (how.time * 1.2);
  const damping = clamp(1 - how.bounce, 0.05, 1);
  const fade = damping * pull;
  const swing = pull * Math.sqrt(1 - damping * damping);
  const gap = to - from;
  const push = fade * gap - velocity;
  const at = (t: number) =>
    to - Math.exp(-fade * t) * (swing ? (push / swing) * Math.sin(swing * t) + gap * Math.cos(swing * t) : gap + push * t);
  const speed = (t: number) => (at(t + 0.0005) - at(t - 0.0005)) / 0.001;
  const near = 0.001 * Math.max(Math.abs(gap), Math.abs(velocity) / pull);
  return { at, speed, over: (t: number) => Math.abs(at(t) - to) <= near && Math.abs(speed(t)) <= near * pull };
}

type Options = { velocity?: number; delay?: number; done?: () => void };

function run(from: number, to: number, how: How, write: (value: number) => void, { velocity, delay = 0, done }: Options = {}) {
  const path = pathOf(from, to, how, velocity);
  let time = -delay;
  const step = (seconds: number) => {
    time += seconds;
    if (time < 0) return;
    if (!path.over(time)) return write(path.at(time));
    moving.delete(step);
    write(to);
    done?.();
  };
  begin(step);
  return { stop: () => void moving.delete(step), speed: () => (time > 0 && moving.has(step) ? path.speed(time) : (velocity ?? 0)) };
}

/** A number that springs to where it is sent. Sent elsewhere on the way, it keeps its place and its speed. */
export function glide(start: number, write: (value: number) => void, how: How = MOVE) {
  let value = start;
  let goal = start;
  let move: ReturnType<typeof run> | undefined;
  const set = (next: number) => {
    value = next;
    write(next);
  };
  const stop = () => {
    move?.stop();
    move = undefined;
  };
  const jump = (next: number) => {
    stop();
    goal = next;
    set(next);
  };
  write(start);
  return {
    get: () => value,
    goal: () => goal,
    stop,
    jump,
    to(next: number, other: How = how, options: Options = {}) {
      if (still.matches) {
        jump(next);
        return options.done?.();
      }
      if (next === goal && !move && next === value && !options.velocity) return options.done?.();
      const velocity = options.velocity ?? ('ease' in other ? 0 : (move?.speed() ?? 0));
      stop();
      goal = next;
      move = run(value, next, other, set, {
        ...options,
        velocity,
        done() {
          move = undefined;
          options.done?.();
        },
      });
    },
  };
}
export type Glide = ReturnType<typeof glide>;

type Frames = { opacity?: number[]; x?: number[]; y?: number[]; scale?: number[]; draw?: number[] };
const playing = new WeakMap<Element, { stop: () => number }>();

/** The value a part of the way through a list of values. Goes on past the end, for springs that do. */
function between(values: number[], part: number) {
  const at = part * (values.length - 1);
  const index = clamp(Math.floor(at), 0, values.length - 2);
  return values[index] + (values[index + 1] - values[index]) * (at - index);
}

/** A short move that ends where it began or fades out: a nudge, a shake, a line that is drawn. */
export function play(node: HTMLElement | SVGElement, frames: Frames, how: How = MOVE, options: { delay?: number; done?: () => void } = {}) {
  if (still.matches) return options.done?.();
  const seen = playing.get(node)?.stop() ?? 0;
  let { opacity } = frames;
  // Started over halfway, it does not get paler again.
  if (opacity && seen > opacity[0]) opacity = [seen, ...opacity.slice(1)];
  const { x, y, scale, draw } = frames;
  let shown = 1;
  const write = (part: number) => {
    if (opacity) node.style.opacity = `${(shown = clamp(between(opacity, part), 0, 1))}`;
    if (x || y) node.style.translate = `${x ? between(x, part) : 0}px ${y ? between(y, part) : 0}px`;
    if (scale) node.style.scale = `${between(scale, part)}`;
    if (draw) {
      node.setAttribute('pathLength', '1');
      node.style.strokeDasharray = `${clamp(between(draw, part), 0, 1)} 1`;
    }
  };
  const clear = () => {
    const last = (values?: number[]) => values?.[values.length - 1];
    if (last(opacity) === 1) node.style.opacity = '';
    if (!last(x) && !last(y)) node.style.translate = '';
    if (last(scale) === 1) node.style.scale = '';
    if (last(draw) === 1) node.style.strokeDasharray = '';
    playing.delete(node);
  };
  write(0);
  const move = run(0, 1, how, write, {
    delay: options.delay,
    done() {
      clear();
      options.done?.();
    },
  });
  playing.set(node, {
    stop() {
      move.stop();
      clear();
      return opacity ? shown : 0;
    },
  });
}

/** New words arrive with a small step up. They can be read from the first frame, so they never start out invisible. */
export function swap(node: HTMLElement, text: string) {
  if (node.textContent === text) return;
  node.textContent = text;
  arrive(node);
}
export const arrive = (node: HTMLElement, delay = 0) => play(node, { opacity: [0.35, 1], y: [4, 0] }, MOVE, { delay });

/** Runs once, when enough of the picture is in view. */
export function seen(node: Element, amount: number, start: () => void) {
  if (!('IntersectionObserver' in window)) return;
  const watch = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      watch.disconnect();
      start();
    },
    { threshold: amount }
  );
  watch.observe(node);
}

/** Runs whenever the picture has left the screen, so nothing plays to an empty room. */
export function gone(node: Element, act: () => void) {
  if (!('IntersectionObserver' in window)) return;
  new IntersectionObserver(([entry]) => !entry.isIntersecting && act()).observe(node);
}
