// The parts that the pictures in posts are worked with. Styles in src/styles/visuals.css.
import { animate, inView, motionValue } from 'motion';

export const still = window.matchMedia('(prefers-reduced-motion: reduce)');

type How = { type: 'spring'; visualDuration: number; bounce: number } | { duration: number; ease: 'easeOut' };
/** Lands with a little give. */
export const SPRING: How = { type: 'spring', visualDuration: 0.34, bounce: 0.2 };
/** Lands flat, for text and heights. */
export const SOFT: How = { type: 'spring', visualDuration: 0.38, bounce: 0 };
/** Arrives on time, for numbers that are read. */
export const COUNT: How = { duration: 0.45, ease: 'easeOut' };
/** Stays right under the finger. */
const TIGHT: How = { type: 'spring', visualDuration: 0.09, bounce: 0 };

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** A number that springs to where it is sent, and keeps its speed when it is sent elsewhere on the way. */
export function glide(start: number, write: (value: number) => void, how = SPRING) {
  const value = motionValue(start);
  let goal = start;
  value.on('change', write);
  write(start);
  const jump = (next: number) => {
    goal = next;
    value.jump(next);
    write(next);
  };
  return {
    value,
    goal: () => goal,
    jump,
    to(next: number, other = how) {
      if (still.matches) return jump(next);
      goal = next;
      animate(value, next, other);
    },
  };
}

/** Plays once on an element, unless the reader asked for less motion. */
export function play(node: Element, frames: Record<string, unknown>, options: Record<string, unknown> = SOFT) {
  if (!still.matches) return animate(node, frames as never, options as never);
}

/** New words come up from below. */
export function swap(node: HTMLElement, text: string) {
  if (node.textContent === text) return;
  node.textContent = text;
  play(node, { opacity: [0, 1], y: [5, 0] }, { duration: 0.24, ease: 'easeOut' });
}

/** Runs once, when the picture is first well in view. */
export function seen(node: Element, start: () => void) {
  if (!('IntersectionObserver' in window)) return;
  inView(node, () => start(), { amount: 0.6 });
}

export function onResize(nodes: Element[], act: () => void) {
  if (!('ResizeObserver' in window)) return;
  const watch = new ResizeObserver(act);
  for (const node of nodes) watch.observe(node);
}

export function make<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function draw<Tag extends keyof SVGElementTagNameMap>(tag: Tag, attributes: Record<string, string>) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

export const code = (text: string) => make('code', '', text);

export function button(className: string, text: string, label?: string) {
  const node = make('button', className, text);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  return node;
}

/** Read out by screen readers whenever its text changes. */
export function status() {
  const spoken = make('p', 'visually-hidden');
  spoken.setAttribute('role', 'status');
  return spoken;
}

/** Choices side by side. The marker slides to the one that is pressed, and can be dragged across them. */
export function choicesFor(name: string, labels: (string | Node)[], pick: (index: number) => void, start = 0) {
  const group = make('div', 'choices');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', name);
  const title = make('p', 'control__name', name);
  const marker = make('span', 'choices__marker');
  let current = start;

  const buttons = labels.map((label, index) => {
    const choice = button('choice', '');
    const words = make('span');
    words.append(typeof label === 'string' ? label : label.cloneNode(true));
    choice.append(words);
    choice.addEventListener('click', () => choose(index));
    return choice;
  });
  const [x, y, width, height] = [
    glide(0, (value) => marker.style.setProperty('--x', `${value}px`)),
    glide(0, (value) => marker.style.setProperty('--y', `${value}px`)),
    glide(0, (value) => (marker.style.width = `${Math.max(value, 0)}px`)),
    glide(0, (value) => (marker.style.height = `${Math.max(value, 0)}px`)),
  ];

  function place(now = false) {
    const on = buttons[current];
    const goals = [on.offsetLeft, on.offsetTop, on.offsetWidth, on.offsetHeight];
    [x, y, width, height].forEach((side, index) => (now ? side.jump(goals[index]) : side.to(goals[index])));
  }
  function choose(index: number) {
    if (index === current) return;
    current = index;
    turn();
    place();
    pick(index);
  }
  const turn = () => buttons.forEach((choice, at) => choice.setAttribute('aria-pressed', String(at === current)));

  // Dragging picks whatever is under the pointer.
  let from: { x: number; y: number } | undefined;
  group.addEventListener('pointerdown', (event) => {
    if (event.button === 0) from = { x: event.clientX, y: event.clientY };
  });
  group.addEventListener('pointermove', (event) => {
    if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) return void (from = undefined);
    group.classList.add('is-held');
    const under = buttons.findIndex((choice) => {
      const box = choice.getBoundingClientRect();
      return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top - 12 && event.clientY <= box.bottom + 12;
    });
    if (under >= 0) choose(under);
  });
  const release = () => {
    from = undefined;
    group.classList.remove('is-held');
  };
  for (const end of ['pointerup', 'pointercancel', 'pointerleave']) group.addEventListener(end, release);
  group.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const next = clamp(current + step, 0, buttons.length - 1);
    buttons[next].focus();
    choose(next);
  });

  turn();
  group.append(marker, ...buttons);
  onResize([group], () => place(true));
  return { title, group };
}

type Scrub = {
  name: string;
  max: number;
  step: number;
  value: number;
  /** What the handle stands on. Gets room above for it. */
  frame: HTMLElement;
  /** From the left end to the right end of the values. */
  track: HTMLElement;
  /** Take hold anywhere on the frame, or only by the handle and what is level with it. */
  anywhere?: boolean;
  /** Draw a line down through the frame. */
  line?: boolean;
  /** Called on every frame of the way, with a value between the steps. Gives the words on the handle. */
  move: (at: number) => string;
  /** Called when a step is reached. Gives the words for screen readers. */
  settle: (value: number, first: boolean) => string;
};

/** A handle on the picture itself. A range input behind it takes the keys. */
export function scrubFor({ name, max, step, value, frame, track, anywhere = true, line = true, move, settle }: Scrub) {
  const root = make('div', `scrub${anywhere ? '' : ' scrub--top'}`);
  const range = make('input', 'scrub__range');
  range.type = 'range';
  Object.assign(range, { min: '0', max: String(max), step: String(step), value: String(value) });
  range.setAttribute('aria-label', name);
  const grip = make('span', 'scrub__grip');
  const rule = make('span', 'scrub__line');
  const pill = make('span', 'scrub__pill');
  const words = make('span', 'scrub__words');
  pill.append(words);
  for (const part of [rule, pill]) part.setAttribute('aria-hidden', 'true');
  root.append(range, grip, ...(line ? [rule] : []), pill);
  frame.classList.add('scrubbed');
  frame.append(root);

  let [left, wide, room, half] = [0, 0, 0, 0];
  let touched = false;
  let running: { stop: () => void } | undefined;
  let onStop: (() => void) | undefined;

  const at = glide(value, paint);
  function paint(raw: number) {
    const shown = clamp(raw, 0, max);
    const text = move(shown);
    if (words.textContent !== text) {
      words.textContent = text;
      half = pill.offsetWidth / 2;
    }
    const x = left + (shown / max) * wide;
    rule.style.transform = `translateX(${x}px)`;
    // The words stay inside the picture. The line stays where it belongs.
    pill.style.transform = `translateX(${room ? clamp(x, half, room - half) : x}px) translateX(-50%)`;
  }
  function measure() {
    const [outer, inner] = [frame.getBoundingClientRect(), track.getBoundingClientRect()];
    [left, wide, room, half] = [inner.left - outer.left, inner.width, outer.width, pill.offsetWidth / 2];
    paint(at.value.get());
  }
  function set(next: number, first = false) {
    if (next === value && !first) return;
    value = next;
    range.value = String(next);
    range.setAttribute('aria-valuetext', settle(next, first));
  }
  function stop() {
    running?.stop();
    running = undefined;
    onStop?.();
    onStop = undefined;
  }
  function go(next: number, held = false) {
    touched = true;
    stop();
    set(next);
    at.to(next, held && step / max < 0.08 ? TIGHT : SPRING);
  }

  const under = (event: PointerEvent) => {
    const box = track.getBoundingClientRect();
    const spot = box.width ? ((event.clientX - box.left) / box.width) * max : value;
    return clamp(Math.round(spot / step) * step, 0, max);
  };
  let down: { x: number; live: boolean } | undefined;
  const hold = (event: PointerEvent) => {
    root.classList.add('is-held');
    range.focus({ preventScroll: true });
    go(under(event), true);
  };
  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // A finger may only be scrolling past. It has to move sideways or tap.
    down = { x: event.clientX, live: event.pointerType !== 'touch' };
    if (!down.live) return;
    event.preventDefault();
    hold(event);
    try {
      grip.setPointerCapture(event.pointerId);
    } catch {
      // Without it, dragging only ends when the pointer leaves the picture.
    }
  });
  grip.addEventListener('pointermove', (event) => {
    if (!down) return;
    if (!down.live && Math.abs(event.clientX - down.x) < 5) return;
    down.live = true;
    hold(event);
  });
  const release = () => {
    down = undefined;
    root.classList.remove('is-held');
  };
  grip.addEventListener('pointerup', (event) => {
    if (down && !down.live) hold(event);
    release();
  });
  for (const end of ['pointercancel', 'lostpointercapture']) grip.addEventListener(end, release);
  range.addEventListener('input', () => go(Number(range.value)));

  set(value, true);
  measure();
  onResize([frame, track], measure);
  // A small tug the first time it is seen, to show that it moves.
  seen(frame, () => {
    if (touched || still.matches) return;
    at.to(value + (value < max ? 1 : -1) * max * 0.045, SOFT);
    window.setTimeout(() => !touched && at.to(value), 330);
  });

  return {
    value: () => value,
    go,
    stop,
    /** Moves on its own to the end, evenly. */
    run(seconds: number, ended: () => void) {
      touched = true;
      stop();
      if (still.matches) {
        go(max);
        return ended();
      }
      const from = value >= max ? 0 : at.value.get();
      if (value >= max) at.jump(0);
      onStop = ended;
      const off = at.value.on('change', (now) => set(clamp(Math.floor(now / step) * step, 0, max)));
      const moving = animate(at.value, max, { duration: seconds * ((max - from) / max), ease: 'linear' });
      running = {
        stop() {
          off();
          moving.stop();
        },
      };
      void moving.then(() => {
        if (at.value.get() < max || !running) return;
        set(max);
        stop();
      });
    },
  };
}

const PLAY = 'M4.5 2.8v10.4l8.4-5.2z';
const PAUSE = 'M4 3h3v10H4zM9 3h3v10H9z';
const REPLAY = 'M8 3V.8L4.6 3.9 8 7V4.8a3.7 3.7 0 1 1-3.7 3.7H2.5A5.5 5.5 0 1 0 8 3z';

/** A round button that plays and stops. */
export function playButton(act: () => void) {
  const node = button('visual__play', '');
  const shape = draw('path', { d: PLAY });
  const picture = draw('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' });
  picture.append(shape);
  const word = make('span', '', '재생');
  node.append(picture, word);
  node.addEventListener('click', act);
  return {
    node,
    show(text: '재생' | '멈춤' | '처음부터') {
      word.textContent = text;
      shape.setAttribute('d', { 재생: PLAY, 멈춤: PAUSE, 처음부터: REPLAY }[text]);
    },
  };
}
