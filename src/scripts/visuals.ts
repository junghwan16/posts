// Controls for the blocks drawn by src/markdown/visuals.mjs. The words are already on the page.
import { animate } from 'motion';
import { SOFT, SPRING, button, choicesFor, glide, make, play, playButton, scrubFor, status, still, swap } from './controls';
import { chart } from './chart';
import { flow } from './flow';
import { quiz } from './quiz';

/** src/widgets/이름.ts, each with a default export that fills its figure. */
const widgets = import.meta.glob<(figure: HTMLElement) => void>('../widgets/*.ts', { eager: true, import: 'default' });

function steps(figure: HTMLElement) {
  const scenes = Array.from(figure.querySelectorAll<HTMLElement>('.scene'));
  const titleOf = (scene: HTMLElement) => scene.querySelector('.scene__title')?.textContent?.trim() ?? '';
  const textOf = (scene: HTMLElement) => scene.querySelector('.scene__text')?.textContent ?? '';
  const last = scenes.length - 1;
  let current = 0;
  let playing: { stop: () => void } | undefined;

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
    return { dot, fill, amount: glide(0, (value) => (fill.style.width = `${Math.min(Math.max(value, 0), 1) * 100}%`), SOFT) };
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
      play(from, { opacity: [1, 0], x: [0, -18 * way] }, { duration: 0.18, ease: 'easeIn' });
      play(to, { opacity: [0, 1], x: [26 * way, 0] }, { ...SOFT, delay: 0.08 });
      // What changed since the scene before comes last.
      to.querySelectorAll('.value.is-changed, .pieces').forEach((value, at) => {
        play(value, { opacity: [0, 1], y: [8, 0] }, { ...SPRING, delay: 0.22 + at * 0.07 });
      });
      spoken.textContent = `${titleOf(to)}. ${textOf(to)}`;
    }
    draw();
  }

  function stop() {
    playing?.stop();
    playing = undefined;
    dots[current].amount.to(1);
    draw();
  }

  /** Longer scenes stay up longer, and the bar of the scene shows how much is left. */
  function playOn() {
    const { amount } = dots[current];
    amount.jump(0);
    const wait = 1.5 + textOf(scenes[current]).length * 0.045;
    const filling = still.matches ? undefined : animate(amount.value, 1, { duration: wait, ease: 'linear' });
    const timer = window.setTimeout(() => {
      playing = undefined;
      show(current + 1);
      if (current < last) playOn();
    }, wait * 1000);
    playing = {
      stop() {
        window.clearTimeout(timer);
        filling?.stop();
      },
    };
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
      for (const cut of cuts) cut.style.left = `${(at / length) * 100}%`;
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
          if (on && !first) play(result, { opacity: [0, 1], y: [6, 0] }, SOFT);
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

type Place = { left: number; width: number };

/** Shows one state at a time. Bars and dots spring from wherever they are to where the state has them. */
function states(figure: HTMLElement) {
  const { name = '' } = figure.dataset;
  const all = Array.from(figure.querySelectorAll<HTMLElement>('.state'));
  const nameOf = (state: HTMLElement) => state.querySelector<HTMLElement>('.state__name')!;
  const kinds = ['.runs__span', '.runs__start', '.bars__bar'];
  const pieces = all.map((state) =>
    Array.from(state.querySelectorAll<HTMLElement>('.runs__line, .bars__line'), (line) =>
      kinds.map((kind) => {
        const node = line.querySelector<HTMLElement>(kind);
        return node && { node, home: { left: parseFloat(node.style.left || '0'), width: parseFloat(node.style.width || '0') }, sized: node.style.width !== '' };
      })
    )
  );
  const spoken = status();
  // Where every piece stands right now, by line and kind.
  const standing = new Map<string, Place>();
  let moving: { stop: () => void }[] = [];
  let current = 0;

  function show(index: number) {
    const [from, to] = [all[current], all[index]];
    const first = index === current;
    current = index;
    for (const one of moving) one.stop();
    moving = [];
    all.forEach((state, at) => state.classList.toggle('is-on', at === index));
    pieces[index].forEach((line, at) =>
      line.forEach((piece, kind) => {
        const key = `${at} ${kind}`;
        const start = standing.get(key);
        if (!piece) return void standing.delete(key);
        const { node, home, sized } = piece;
        const write = ({ left, width }: Place) => {
          node.style.left = `${left}%`;
          if (sized) node.style.width = `${Math.max(width, 0)}%`;
          standing.set(key, { left, width });
        };
        if (first || still.matches) return write(home);
        if (!start) {
          write(home);
          play(node, { opacity: [0, 1] }, { duration: 0.3 });
          return;
        }
        // The dot sets off a moment after its days.
        const delay = kinds[kind] === '.runs__start' ? 0.06 : 0;
        write(start);
        moving.push(
          animate(0, 1, {
            ...SPRING,
            delay,
            onUpdate: (part) => write({ left: start.left + (home.left - start.left) * part, width: start.width + (home.width - start.width) * part }),
          })
        );
      })
    );
    if (first) return;
    const words = (state: HTMLElement) => Array.from(state.querySelectorAll<HTMLElement>('.bars__note, .bars__text, .bars__value'));
    const before = words(from).map((note) => note.textContent);
    words(to).forEach((note, at) => {
      if (note.textContent !== before[at]) play(note, { opacity: [0, 1], y: [6, 0] }, { ...SOFT, delay: 0.1 });
    });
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
    return { label: line.previousElementSibling?.textContent, word, span, dot, from, to: from + parseFloat(span?.style.width ?? '0'), starts: parseFloat(dot.style.left), on: true };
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
        if (row.span) row.span.style.width = `${Math.max(0, Math.min(place, row.to) - row.from)}%`;
        const on = place >= row.starts - 0.01;
        if (on !== row.on) {
          row.on = on;
          row.dot.style.visibility = on ? 'visible' : 'hidden';
          if (on && ready) {
            play(row.dot, { scale: [0.2, 1] }, { ...SPRING, bounce: 0.55 });
            ripple(row.dot);
          }
        }
        const word = on ? '실행' : place > row.from ? '쌓이는 중' : '시작 전';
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
  void play(ring, { scale: [1, 3.4], opacity: [0.5, 0] }, { duration: 0.7, ease: 'easeOut' })?.then(() => ring.remove());
}

const kinds: Record<string, (figure: HTMLElement) => void> = { steps, timeline, chart, quiz, flow };

for (const figure of document.querySelectorAll<HTMLElement>('[data-visual]')) {
  const { visual = '', widget, control, clock: hasClock } = figure.dataset;
  const start = widget ? widgets[`../widgets/${widget}.ts`] : control ? states : hasClock ? clock : kinds[visual];
  // One broken picture leaves the others, and its own words, as they are.
  try {
    if (start) figure.classList.add('is-live');
    start?.(figure);
  } catch (error) {
    figure.classList.remove('is-live');
    console.error(error);
  }
}
