// The parts that the pictures in posts are worked with. Styles in src/styles/visuals.css.
import { HOLD, MOVE, THROW, clamp, evenly, glide, gone, seen, still, together } from './motion';

/** Runs once at the start and whenever a size changes. The page has just been laid out then, so reading sizes costs nothing. */
export function onResize(nodes: Element[], act: () => void) {
  if (!('ResizeObserver' in window)) return act();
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
  const box = { left: 0, right: 0, top: 0, bottom: 0 };
  let [wide, tall] = [0, 0];
  const drawMarker = together(() => {
    marker.style.transform = `translate(${box.left}px, ${box.top}px)`;
    const [width, height] = [Math.max(box.right - box.left, 0), Math.max(box.bottom - box.top, 0)];
    if (Math.abs(width - wide) > 0.1) marker.style.width = `${(wide = width)}px`;
    if (Math.abs(height - tall) > 0.1) marker.style.height = `${(tall = height)}px`;
  });
  const edge = (side: keyof typeof box) =>
    glide(0, (value) => {
      box[side] = value;
      drawMarker();
    });
  const [left, right, top, bottom] = [edge('left'), edge('right'), edge('top'), edge('bottom')];
  /** Where every choice stands in the group. Measured when sizes change, never while something moves. */
  let spots: (typeof box)[] = [];

  function place(now = false) {
    const goal = spots[current];
    if (!goal) return;
    // The edge in front sets off faster than the one behind, so the marker stretches on its way.
    const [front, behind] = [{ ...MOVE, time: 0.2 }, { ...MOVE, time: 0.32 }];
    const pair = (first: typeof left, second: typeof left, start: number, end: number) => {
      if (now) {
        first.jump(start);
        second.jump(end);
        return;
      }
      const ahead = start > first.goal();
      first.to(start, ahead ? behind : front);
      second.to(end, ahead ? front : behind);
    };
    pair(left, right, goal.left, goal.right);
    pair(top, bottom, goal.top, goal.bottom);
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
  let from: { x: number; y: number; left: number; top: number } | undefined;
  group.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const { left, top } = group.getBoundingClientRect();
    from = { x: event.clientX, y: event.clientY, left: left + group.clientLeft, top: top + group.clientTop };
    group.classList.add('is-held');
  });
  group.addEventListener('pointermove', (event) => {
    if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) < 6) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) return void (from = undefined);
    const [x, y] = [event.clientX - from.left, event.clientY - from.top];
    const under = spots.findIndex((spot) => x >= spot.left && x <= spot.right && y >= spot.top - 12 && y <= spot.bottom + 12);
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
  onResize([group], () => {
    spots = buttons.map((node) => ({ left: node.offsetLeft, right: node.offsetLeft + node.offsetWidth, top: node.offsetTop, bottom: node.offsetTop + node.offsetHeight }));
    place(true);
  });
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
  let onStop: (() => void) | undefined;
  /** It moves by itself, and the value goes along with it. */
  let rolling = false;
  let shownWords = '';

  const at = glide(value, (raw) => {
    if (onStop) set(clamp(Math.floor(raw / step) * step, 0, max));
    else if (rolling) set(nearest(raw));
    paint(raw);
  });
  const nearest = (raw: number) => clamp(Math.round(raw / step) * step, 0, max);
  function paint(raw: number) {
    const shown = clamp(raw, 0, max);
    const text = move(shown);
    if (text !== shownWords) words.textContent = shownWords = text;
    const x = left + (raw / max) * wide;
    if (line) rule.style.transform = `translateX(${x}px)`;
    // The words stay inside the picture, apart from the little they give when pulled past an end.
    const give = ((raw - shown) / max) * wide;
    pill.style.transform = `translateX(${(room ? clamp(x, half, room - half) : x) + (room ? give : 0)}px) translateX(-50%)`;
  }
  function measure() {
    const [outer, inner] = [frame.getBoundingClientRect(), track.getBoundingClientRect()];
    [left, wide, room, half] = [inner.left - outer.left, inner.width, outer.width, pill.offsetWidth / 2];
    paint(at.get());
  }
  function set(next: number, first = false) {
    if (next === value && !first) return;
    value = next;
    range.value = String(next);
    range.setAttribute('aria-valuetext', settle(next, first));
  }
  function stop() {
    rolling = false;
    at.stop();
    if (!onStop) return;
    const ended = onStop;
    onStop = undefined;
    ended();
  }

  /* Under a finger the handle is where the finger is, on the very same frame. */
  type Grab = { x: number; live: boolean; left: number; wide: number; path: { x: number; time: number }[] };
  let down: Grab | undefined;
  /** How far the handle still is from the finger, in values. Taken hold of by its words, it stays that far. */
  const lag = glide(0, () => down?.live && follow());
  const spotOf = (x: number, grab: Grab) => (grab.wide ? ((x - grab.left) / grab.wide) * max : value);
  function follow() {
    if (!down) return;
    const spot = spotOf(down.x, down) + lag.get();
    const inside = clamp(spot, 0, max);
    set(nearest(spot));
    if (spot === inside || !wide) return at.jump(inside);
    // Past the ends it gives way less and less, and never more than 18 pixels.
    const past = ((spot - inside) / max) * wide;
    const give = Math.sign(past) * 18 * (1 - 1 / ((Math.abs(past) * 0.55) / 18 + 1));
    at.jump(inside + (give / wide) * max);
  }
  function hold(event: PointerEvent) {
    if (!down) return;
    if (!down.live) {
      down.live = true;
      touched = true;
      stop();
      root.classList.add('is-held');
      range.focus({ preventScroll: true });
      const away = at.get() - spotOf(event.clientX, down);
      lag.jump(away);
      if ((Math.abs(away) / max) * down.wide > Math.max(half, 16)) lag.to(0, HOLD);
    }
    down.x = event.clientX;
    down.path.push({ x: event.clientX, time: event.timeStamp });
    if (down.path.length > 8) down.path.shift();
    follow();
  }
  /** Pixels a second over the last moments. A finger that has come to rest throws nothing. */
  function speedAt(time: number, { path }: Grab) {
    const recent = path.filter((point) => time - point.time < 90);
    if (recent.length < 2 || time - recent[recent.length - 1].time > 50) return 0;
    const [first, last] = [recent[0], recent[recent.length - 1]];
    return last.time > first.time ? ((last.x - first.x) / (last.time - first.time)) * 1000 : 0;
  }
  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const box = track.getBoundingClientRect();
    down = { x: event.clientX, live: false, left: box.left, wide: box.width, path: [] };
    // A finger may only be scrolling past. It has to move sideways or tap.
    if (event.pointerType === 'touch') return;
    event.preventDefault();
    hold(event);
    try {
      grip.setPointerCapture(event.pointerId);
    } catch {
      // Without it, dragging only ends when the pointer leaves the picture.
    }
  });
  grip.addEventListener('pointermove', (event) => {
    if (!down || (!down.live && Math.abs(event.clientX - down.x) < 5)) return;
    hold(event);
  });
  function release(event?: PointerEvent) {
    if (!down) return;
    const grab = down;
    down = undefined;
    lag.stop();
    root.classList.remove('is-held');
    if (!grab.live) return;
    // Let go in motion, it runs on to where it would come to rest, and settles on the step nearest to that.
    const speed = event ? (speedAt(event.timeStamp, grab) / (wide || 1)) * max : 0;
    const thrown = Math.abs(speed / max) * wide > 120;
    const goal = nearest(at.get() + (thrown ? speed * 0.1 : 0));
    rolling = thrown;
    at.to(goal, thrown ? THROW : MOVE, {
      velocity: thrown ? speed : 0,
      done() {
        rolling = false;
        set(goal);
      },
    });
  }
  grip.addEventListener('pointerup', (event) => {
    // A tap brings the handle over. It has further to go than a finger that drags.
    if (down && !down.live) {
      const goal = nearest(spotOf(event.clientX, down));
      down = undefined;
      touched = true;
      stop();
      set(goal);
      return at.to(goal);
    }
    release(event);
  });
  for (const end of ['pointercancel', 'lostpointercapture']) grip.addEventListener(end, () => release());
  // A key is pressed many times in a row, so what it does is there at once.
  range.addEventListener('input', () => {
    touched = true;
    stop();
    set(Number(range.value));
    at.jump(value);
  });

  set(value, true);
  onResize([frame, track], measure);
  // The words take more or less room. Told so after the page is laid out, there is no need to ask.
  onResize([pill], () => {
    const now = pill.offsetWidth / 2;
    if (now === half) return;
    half = now;
    paint(at.get());
  });
  gone(frame, () => {
    if (down) return;
    stop();
    at.jump(value);
  });
  // A small tug the first time it is seen, to show that it moves.
  seen(frame, 0.7, () => {
    if (touched || still.matches) return;
    at.to(value + (value < max ? 1 : -1) * max * 0.035, MOVE, { done: () => !touched && at.to(value) });
  });

  return {
    value: () => value,
    stop,
    /** Moves on its own to the end, evenly. */
    run(seconds: number, ended: () => void) {
      touched = true;
      stop();
      if (still.matches) {
        set(max);
        at.jump(max);
        return ended();
      }
      if (value >= max) at.jump(0);
      const from = at.get();
      onStop = ended;
      at.to(max, evenly(seconds * ((max - from) / max)), {
        done() {
          set(max);
          stop();
        },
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
