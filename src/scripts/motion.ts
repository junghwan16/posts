// How things move on this blog. The rules behind it are in AGENTS.md.
import { JSAnimation, interpolate, motionValue } from 'motion';

export const still = window.matchMedia('(prefers-reduced-motion: reduce)');

type Spring = { type: 'spring'; visualDuration: number; bounce: number };
type Curve = { type: 'keyframes'; duration: number; ease: 'linear' | 'easeOut' | 'easeInOut' };
export type How = Spring | Curve;

/** For things that travel. Lands with a little give. */
export const MOVE: Spring = { type: 'spring', visualDuration: 0.32, bounce: 0.18 };
/** For sizes and text. Lands flat. */
export const REST: Spring = { type: 'spring', visualDuration: 0.34, bounce: 0 };
/** For what is under the finger. */
export const HOLD: Spring = { type: 'spring', visualDuration: 0.08, bounce: 0 };
/** For numbers that are read. A spring would hang on the last digits. */
export const COUNT: Curve = { type: 'keyframes', duration: 0.4, ease: 'easeOut' };
export const evenly = (duration: number): Curve => ({ type: 'keyframes', duration, ease: 'linear' });

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/**
 * Runs a number from one value to another. Everything goes through here and so shares one clock:
 * bars, words and lines that change together stay together, which the browser's own animations don't promise.
 */
function run(from: number, to: number, how: How, step: (value: number) => void, options: { velocity?: number; delay?: number; done?: () => void } = {}) {
  const { done, velocity, delay = 0 } = options;
  // This class counts in milliseconds, apart from a spring's visualDuration.
  const speed = how.type === 'spring' ? how : { ...how, duration: how.duration * 1000 };
  return new JSAnimation<number>({ keyframes: [from, to], ...speed, velocity, delay: delay * 1000, onUpdate: step, onComplete: done });
}

/** A number that springs to where it is sent. Sent elsewhere on the way, it keeps its speed. */
export function glide(start: number, write: (value: number) => void, how: How = MOVE) {
  const value = motionValue(start);
  let goal = start;
  let moving: JSAnimation<number> | undefined;
  const set = (next: number) => {
    value.set(next);
    write(next);
  };
  const stop = () => {
    moving?.stop();
    moving = undefined;
  };
  write(start);
  const jump = (next: number) => {
    stop();
    goal = next;
    value.jump(next);
    write(next);
  };
  return {
    get: () => value.get(),
    goal: () => goal,
    stop,
    jump,
    to(next: number, other: How = how, options: { delay?: number; done?: () => void } = {}) {
      if (still.matches) {
        jump(next);
        return options.done?.();
      }
      if (next === goal && !moving && next === value.get()) return options.done?.();
      const velocity = other.type === 'spring' ? value.getVelocity() : 0;
      stop();
      goal = next;
      moving = run(value.get(), next, other, set, {
        velocity,
        ...options,
        done() {
          moving = undefined;
          options.done?.();
        },
      });
    },
  };
}
export type Glide = ReturnType<typeof glide>;

type Frames = { opacity?: number[]; x?: number[]; y?: number[]; scale?: number[]; draw?: number[] };
const playing = new WeakMap<Element, { stop: () => void }>();

/** A short move that ends where it began or fades out: a nudge, a shake, a line that is drawn. */
export function play(node: HTMLElement | SVGElement, frames: Frames, how: How = REST, options: { delay?: number; done?: () => void } = {}) {
  if (still.matches) return options.done?.();
  playing.get(node)?.stop();
  const at = Object.fromEntries(
    Object.entries(frames).map(([name, values]) => [name, interpolate(values.map((_, index) => index / (values.length - 1)), values, { clamp: false })])
  ) as Record<keyof Frames, ((part: number) => number) | undefined>;
  const write = (part: number) => {
    if (at.opacity) node.style.opacity = `${clamp(at.opacity(part), 0, 1)}`;
    if (at.x || at.y) node.style.translate = `${at.x?.(part) ?? 0}px ${at.y?.(part) ?? 0}px`;
    if (at.scale) node.style.scale = `${at.scale(part)}`;
    if (at.draw) {
      node.setAttribute('pathLength', '1');
      node.style.strokeDasharray = `${clamp(at.draw(part), 0, 1)} 1`;
    }
  };
  const clear = () => {
    const last = (values?: number[]) => values?.[values.length - 1];
    if (last(frames.opacity) === 1) node.style.opacity = '';
    if (!last(frames.x) && !last(frames.y)) node.style.translate = '';
    if (last(frames.scale) === 1) node.style.scale = '';
    if (last(frames.draw) === 1) node.style.strokeDasharray = '';
    playing.delete(node);
  };
  write(0);
  const moving = run(0, 1, how, write, {
    delay: options.delay,
    done() {
      clear();
      options.done?.();
    },
  });
  playing.set(node, {
    stop() {
      moving.stop();
      clear();
    },
  });
}

/** New words arrive with a small step up. They can be read from the first frame, so they never start out invisible. */
export function swap(node: HTMLElement, text: string) {
  if (node.textContent === text) return;
  node.textContent = text;
  arrive(node);
}
export const arrive = (node: HTMLElement, delay = 0) => play(node, { opacity: [0.35, 1], y: [4, 0] }, REST, { delay });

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
