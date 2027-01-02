// Controls for the blocks drawn by src/markdown/visuals.mjs. The words are already on the page.
import { button, choicesFor, make, onResize, playButton, scrubFor, status } from './controls';
import { MOVE, THROW, arrive, easeInOut, eased, evenly, glide, gone, play, seen, still, swap, together, type Glide } from './motion';
import { chart } from './chart';
import { flow } from './flow';
import { quiz } from './quiz';

/** src/widgets/이름.ts, each with a default export that fills its figure. Only posts with one load it. */
const widgets = import.meta.glob<(figure: HTMLElement) => void>('../widgets/*.ts', { import: 'default' });
/** Asked for only by the posts that have one. */
const tryOut = async () => (await import('./try')).default;

/** A bar shows part of a line as wide as the picture. Cutting it out needs no new layout, unlike moving its edges. */
const part = (from: number, to: number) => `inset(0 ${100 - to}% 0 ${from}% round 1rem)`;

function steps(figure: HTMLElement) {
  const scenes = Array.from(figure.querySelectorAll<HTMLElement>('.scene'));
  const titleOf = (scene: HTMLElement) => scene.querySelector('.scene__title')?.textContent?.trim() ?? '';
  const textOf = (scene: HTMLElement) => scene.querySelector('.scene__text')?.textContent ?? '';
  /** The parts of a scene by name, so two scenes can be compared. */
  const partsOf = (scene: HTMLElement) => {
    const parts = new Map<string, HTMLElement>();
    for (const name of ['.scene__title', '.scene__text']) {
      const part = scene.querySelector<HTMLElement>(name);
      if (part) parts.set(name, part);
    }
    scene.querySelectorAll('dt').forEach((term) => {
      const value = term.nextElementSibling as HTMLElement;
      const pieces = value.querySelectorAll<HTMLElement>('.piece');
      if (pieces.length) pieces.forEach((piece) => parts.set(`${term.textContent} ${piece.querySelector('.piece__label')?.textContent}`, piece));
      else parts.set(term.textContent ?? '', value);
    });
    return parts;
  };
  const last = scenes.length - 1;
  let current = 0;
  let playing = false;

  const toggle = playButton(() => {
    if (playing) return stop();
    if (current === last) show(0);
    playOn();
  });
  const back = button('visual__turn', '←', '이전 장면');
  const next = button('visual__turn', '→', '다음 장면');
  const dots = scenes.map((scene) => {
    const dot = button('visual__dot', '', `장면 ${titleOf(scene)}`);
    const track = make('span', 'visual__track');
    const fill = make('span', 'visual__fill');
    track.append(fill);
    dot.append(track);
    return { dot, fill, amount: glide(0, (value) => (fill.style.transform = `translateX(${Math.min(Math.max(value, 0), 1) * 100 - 100}%)`)) };
  });
  const bar = make('div', 'visual__bar');
  bar.append(back, ...dots.map(({ dot }) => dot), next, toggle.node);
  // Read out by screen readers when the scene changes.
  const spoken = status();

  function draw() {
    dots.forEach(({ dot }, index) => dot.setAttribute('aria-current', index === current ? 'step' : 'false'));
    back.setAttribute('aria-disabled', String(current === 0));
    next.setAttribute('aria-disabled', String(current === last));
    toggle.show(playing ? '멈춤' : current === last ? '처음부터' : '재생');
  }

  function show(index: number) {
    if (index < 0 || index > last) return;
    const way = Math.sign(index - current);
    const [from, to] = [scenes[current], scenes[index]];
    current = index;
    dots.forEach(({ amount }, at) => amount.to(at <= index ? 1 : 0));
    if (way) {
      from.classList.remove('is-on');
      to.classList.add('is-on');
      // Only what differs from the scene before moves. The rest stands still, so the eye finds the change.
      const before = partsOf(from);
      let turn = 0;
      for (const [name, part] of partsOf(to)) {
        if (part.outerHTML === before.get(name)?.outerHTML) continue;
        const words = !part.matches('dd');
        play(part, words ? { opacity: [0.35, 1], x: [10 * way, 0] } : { opacity: [0.35, 1], y: [7 * way, 0] }, MOVE, { delay: words ? 0 : 0.05 * ++turn });
      }
      spoken.textContent = `${titleOf(to)}. ${textOf(to)}`;
    }
    draw();
  }

  function stop() {
    playing = false;
    dots[current].amount.to(1);
    draw();
  }

  /** Longer scenes stay up longer, and the bar of the scene shows how much is left. */
  function playOn() {
    const { amount } = dots[current];
    playing = true;
    const next = () => {
      playing = false;
      show(current + 1);
      if (current < last) playOn();
    };
    const wait = 1.5 + textOf(scenes[current]).length * 0.045;
    if (still.matches) {
      // Nothing fills up then, but the scenes still take turns.
      const shown = current;
      window.setTimeout(() => playing && shown === current && next(), wait * 1000);
    } else {
      amount.jump(0);
      // The bar is the clock, so the scene can't change before it is full.
      amount.to(1, evenly(wait), { done: next });
    }
    draw();
  }

  const go = (index: number) => {
    stop();
    show(index);
  };
  back.addEventListener('click', () => go(current - 1));
  next.addEventListener('click', () => go(current + 1));
  dots.forEach(({ dot }, index) => dot.addEventListener('click', () => go(index)));
  bar.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const targets: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last };
    if (!(event.key in targets)) return;
    event.preventDefault();
    go(targets[event.key]);
    dots[current].dot.focus();
  });

  gone(figure, () => playing && stop());
  figure.append(bar, spoken);
  scenes[0].classList.add('is-on');
  dots[0].amount.jump(1);
  draw();
}

function timeline(figure: HTMLElement) {
  const { unit = '', handle = '', start = '0' } = figure.dataset;
  const length = Number(figure.dataset.length ?? 1);
  const results = Array.from(figure.querySelectorAll<HTMLElement>('.result'));
  const lines = Array.from(figure.querySelectorAll<HTMLElement>('.track__line'));
  const cuts = lines.map((line) => {
    const cut = make('span', 'cut');
    line.append(cut);
    return cut;
  });
  const bars = Array.from(figure.querySelectorAll<HTMLElement>('.bar'), (bar) => {
    const from = parseFloat(bar.style.left || '0');
    return { bar, from, wide: parseFloat(bar.style.width || '0'), over: -1 };
  });
  const marks = Array.from(figure.querySelectorAll<HTMLElement>('.mark'), (mark) => ({ mark, at: (parseFloat(mark.style.left) / 100) * length }));
  const frame = make('div', 'tracks');
  const tracks = figure.querySelectorAll('.track');
  tracks[0].before(make('p', 'control__name', handle), frame);
  frame.append(...tracks);

  scrubFor({
    name: handle,
    max: length,
    step: 0.5,
    value: Number(start),
    frame,
    track: lines[0],
    line: false,
    move(at) {
      const place = (at / length) * 100;
      for (const cut of cuts) cut.style.transform = `translateX(${place}%)`;
      // The part of a bar that is already over gets darker.
      for (const one of bars) {
        const over = Math.min(Math.max((place - one.from) / one.wide, 0), 1) * 100;
        if (over !== one.over) one.bar.style.setProperty('--over', `${(one.over = over)}%`);
      }
      for (const { mark, at: when } of marks) {
        const passed = at >= when;
        if (passed === mark.classList.contains('is-passed')) continue;
        mark.classList.toggle('is-passed', passed);
      }
      return `${Math.round(at * 2) / 2}${unit}`;
    },
    settle(now, first) {
      const shown = results.filter((result) => {
        const [from, to] = [Number(result.dataset.from), Number(result.dataset.to)];
        const on = now >= from && (now < to || (now === to && to === length));
        if (on !== result.classList.contains('is-on')) {
          result.classList.toggle('is-on', on);
          if (on && !first) arrive(result);
        }
        return on;
      });
      const spoken = shown.map((result) => {
        const track = result.closest('.track')?.querySelector('.track__title')?.textContent;
        return `${track}: ${result.querySelector('.stamp')?.textContent}`;
      });
      return `${now}${unit}. ${spoken.join(', ')}`;
    },
  });
}

/** Shows one state at a time. Bars and dots spring from wherever they are to where the state has them. */
function states(figure: HTMLElement) {
  const { name = '' } = figure.dataset;
  const all = Array.from(figure.querySelectorAll<HTMLElement>('.state'));
  const nameOf = (state: HTMLElement) => state.querySelector<HTMLElement>('.state__name')!;
  type Piece = { node: HTMLElement; left: number; width: number; look: 'part' | 'dot' | 'bar' };
  const pieces = all.map((state) =>
    Array.from(state.querySelectorAll<HTMLElement>('.runs__line, .bars__line'), (line) =>
      ['.runs__span', '.runs__start', '.bars__bar'].map((kind): Piece | null => {
        const node = line.querySelector<HTMLElement>(kind);
        if (!node) return null;
        const [left, width] = [parseFloat(node.style.left || '0'), parseFloat(node.style.width || '0')];
        const look = kind === '.bars__bar' ? 'bar' : kind === '.runs__start' || node.matches('.runs__span--empty') ? 'dot' : 'part';
        if (look === 'part') Object.assign(node.style, { left: '0', width: '100%', clipPath: part(left, left + width) });
        return { node, left, width, look };
      })
    )
  );
  const spoken = status();
  /** How wide a line is, for the pieces that are moved in pixels */
  let across = 0;
  const line = figure.querySelector<HTMLElement>('.runs__line, .bars__line');
  if (line) onResize([line], () => (across = line.offsetWidth));
  // One traveller for every line and kind. It carries its place and speed over from state to state.
  type Traveller = { piece: Piece; left: Glide; width: Glide };
  const travellers = new Map<string, Traveller>();
  function put({ piece: { node, left, width, look }, ...now }: Traveller) {
    const [at, wide] = [now.left.get(), Math.max(now.width.get(), 0)];
    if (look === 'part') node.style.clipPath = part(at, at + wide);
    else node.style.transform = `translateX(${((at - left) / 100) * across}px)${look === 'bar' && width ? ` scaleX(${wide / width})` : ''}`;
  }
  let current = -1;

  function show(index: number) {
    const [from, to] = [all[current], all[index]];
    current = index;
    all.forEach((state, at) => state.classList.toggle('is-on', at === index));
    pieces[index].forEach((line, at) =>
      line.forEach((piece, kind) => {
        const key = `${at} ${kind}`;
        const known = travellers.get(key);
        if (!piece) return void travellers.delete(key);
        const { node, left, width } = piece;
        if (!known) {
          const traveller = { piece } as Traveller;
          const write = together(() => traveller.width && put(traveller));
          traveller.left = glide(left, write);
          traveller.width = glide(width, write);
          travellers.set(key, traveller);
          if (from) play(node, { opacity: [0.35, 1] });
          return;
        }
        known.piece = piece;
        // Stand where the last one stood before anything is painted.
        put(known);
        // A run starts after its days, and so does its dot.
        const delay = kind === 1 ? 0.05 : 0;
        known.left.to(left, MOVE, { delay });
        known.width.to(width, MOVE, { delay });
      })
    );
    if (!from) return;
    const words = (state: HTMLElement) => Array.from(state.querySelectorAll<HTMLElement>('.bars__note, .bars__text, .bars__value'));
    const before = words(from).map((note) => note.textContent);
    words(to).forEach((note, at) => note.textContent !== before[at] && arrive(note));
    spoken.textContent = words(to).map((note) => note.textContent).join(' ');
  }

  const labels = all.map((state) => {
    const label = document.createDocumentFragment();
    label.append(...nameOf(state).cloneNode(true).childNodes);
    return label;
  });
  const { group } = choicesFor(name, labels, show);
  all[0].parentElement!.before(group);
  show(0);
  figure.append(spoken);
}

/** Days fill up as the clock moves, and a run starts once its days are over. */
function clock(figure: HTMLElement) {
  const { clock: name = '', start = '0' } = figure.dataset;
  const days = (figure.dataset.days ?? '').split(',');
  const grid = figure.querySelector<HTMLElement>('.bars')!;
  const columns = figure.querySelector<HTMLElement>('[style*="--columns"]')!;
  columns.style.setProperty('--columns', `${columns.style.getPropertyValue('--columns')} 4.6em`);
  const lines = Array.from(figure.querySelectorAll<HTMLElement>('.runs__line'));
  const rows = lines.map((line) => {
    const word = make('p', 'bars__value');
    line.after(word);
    const span = line.querySelector<HTMLElement>('.runs__span');
    const dot = line.querySelector<HTMLElement>('.runs__start')!;
    const from = parseFloat(span?.style.left ?? '0');
    const to = from + parseFloat(span?.style.width ?? '0');
    if (span) Object.assign(span.style, { left: '0', width: '100%' });
    return { label: line.previousElementSibling?.textContent, word, span, dot, from, to, starts: parseFloat(dot.style.left), on: true, upTo: -1, said: '' };
  });

  let ready = false;
  const scrub = scrubFor({
    name,
    max: days.length,
    step: 0.25,
    value: Number(start),
    frame: grid,
    track: lines[0],
    move(now) {
      const place = (now / days.length) * 100;
      for (const row of rows) {
        const upTo = Math.max(row.from, Math.min(place, row.to));
        if (row.span && upTo !== row.upTo) row.span.style.clipPath = part(row.from, (row.upTo = upTo));
        const on = place >= row.starts - 0.01;
        if (on !== row.on) {
          row.on = on;
          row.dot.style.visibility = on ? 'visible' : 'hidden';
          if (on && ready) {
            play(row.dot, { scale: [0.3, 1] }, THROW);
            ripple(row.dot);
          }
        }
        const word = on ? '실행' : place > row.from ? '쌓이는 중' : '시작 전';
        if (word === row.said) continue;
        row.said = word;
        if (ready) swap(row.word, word);
        else row.word.textContent = word;
      }
      const day = Math.min(Math.floor(now), days.length - 1);
      const hour = Math.floor((now - day) * 24 + 0.01);
      return `${days[day]} ${hour}시`;
    },
    settle: (now) => {
      const day = Math.min(Math.floor(now), days.length - 1);
      return `${days[day]} ${(now - day) * 24}시. ${rows.map(({ label, to, from, starts }) => `${label} ${(now / days.length) * 100 >= starts ? '실행' : (now / days.length) * 100 > from && to > from ? '쌓이는 중' : '시작 전'}`).join(', ')}`;
    },
  });
  ready = true;

  let playing = false;
  const toggle = playButton(() => {
    if (playing) return scrub.stop();
    playing = true;
    toggle.show('멈춤');
    scrub.run(days.length * 1.7, () => {
      playing = false;
      toggle.show(scrub.value() === days.length ? '처음부터' : '재생');
    });
  });
  figure.classList.add('has-play');
  figure.querySelector('.visual__title')!.after(toggle.node);
}

/** A ring that spreads from a dot. */
function ripple(dot: HTMLElement) {
  if (still.matches) return;
  const ring = make('span', 'ripple');
  dot.append(ring);
  play(ring, { scale: [1, 3.2], opacity: [0.45, 0] }, eased(0.6), { done: () => ring.remove() });
}

/** Still bars share one scale of time, so they fill from left to right together, once, when they come into view. */
function bars(figure: HTMLElement) {
  if (still.matches || !('IntersectionObserver' in window)) return;
  const lines = Array.from(figure.querySelectorAll<HTMLElement>('.bars__line'));
  const reach = glide(100, (part) => {
    for (const line of lines) line.style.clipPath = part < 100 ? `inset(-1rem ${100 - part}% -1rem 0)` : '';
  });
  const first = new IntersectionObserver(([{ isIntersecting, boundingClientRect }]) => {
    first.disconnect();
    // Only what is still to come. What is on screen, or above it, stays whole.
    if (isIntersecting || boundingClientRect.top < 0) return;
    reach.jump(0);
    seen(figure, 0.35, () => reach.to(100, eased(0.7, easeInOut)));
  });
  first.observe(figure);
}

const kinds: Record<string, ((figure: HTMLElement) => void) | undefined> = { steps, timeline, bars, chart, quiz, flow };

async function bringToLife(figure: HTMLElement) {
  const { visual = '', widget, control, clock: hasClock } = figure.dataset;
  // One broken picture leaves the others, and its own words, as they are.
  try {
    const start = widget ? await widgets[`../widgets/${widget}.ts`]?.() : control ? states : hasClock ? clock : visual === 'try' ? await tryOut() : kinds[visual];
    if (start) figure.classList.add('is-live');
    start?.(figure);
  } catch (error) {
    figure.classList.remove('is-live');
    console.error(error);
  }
}

/** One at a time, from the top. Between two of them the browser gets to paint and to answer the reader. */
async function bringAllToLife() {
  const all = Array.from(document.querySelectorAll<HTMLElement>('[data-visual]'));
  const later = ({ dataset }: HTMLElement) => dataset.widget || dataset.visual === 'try';
  for (const figure of all.filter((figure) => !later(figure))) {
    await bringToLife(figure);
    await new Promise((next) => setTimeout(next));
  }
  // These bring a script of their own. The ones close by come first, and the rest once the page has nothing else to do.
  const waiting = new Set(all.filter(later));
  const wake = async (figure: HTMLElement) => waiting.delete(figure) && (await bringToLife(figure));
  const rest = async () => {
    for (const figure of waiting) {
      await wake(figure);
      await new Promise((next) => setTimeout(next));
    }
  };
  if (!('IntersectionObserver' in window)) return rest();
  const near = new IntersectionObserver(
    (entries) =>
      entries.forEach(({ isIntersecting, target }) => {
        if (!isIntersecting) return;
        near.unobserve(target);
        void wake(target as HTMLElement);
      }),
    { rootMargin: '1000px 0px' }
  );
  waiting.forEach((figure) => near.observe(figure));
  const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(() => void rest(), { timeout: 4000 }) : setTimeout(rest, 1500));
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}
void bringAllToLife();
