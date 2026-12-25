// Controls for the blocks drawn by src/markdown/visuals.mjs. The words are already on the page.

function button(className: string, text: string, label?: string) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = text;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

function sliderFor(name: string, max: number, step: number, value: number) {
  const slider = document.createElement('label');
  slider.className = 'slider';
  const time = document.createElement('span');
  time.className = 'slider__time';
  const title = document.createElement('span');
  title.className = 'slider__name';
  title.append(`${name} `, time);
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = String(max);
  range.step = String(step);
  range.value = String(value);
  range.setAttribute('aria-label', name);
  slider.append(title, range);
  return { slider, time, range };
}

function steps(figure: HTMLElement) {
  const scenes = Array.from(figure.querySelectorAll<HTMLElement>('.scene'));
  const titleOf = (scene: HTMLElement) => scene.querySelector('.scene__title')?.textContent?.trim() ?? '';
  const textOf = (scene: HTMLElement) => scene.querySelector('.scene__text')?.textContent ?? '';
  let current = 0;
  let timer = 0;

  const play = button('visual__play', '재생');
  const back = button('visual__turn', '←', '이전 장면');
  const next = button('visual__turn', '→', '다음 장면');
  const dots = scenes.map((scene, index) => button('visual__dot', String(index + 1), `장면 ${titleOf(scene)}`));
  const bar = document.createElement('div');
  bar.className = 'visual__bar';
  bar.append(back, ...dots, next, play);
  // Read out by screen readers when the scene changes.
  const spoken = document.createElement('p');
  spoken.className = 'visually-hidden';
  spoken.setAttribute('role', 'status');

  function draw() {
    const last = scenes.length - 1;
    scenes.forEach((scene, index) => scene.classList.toggle('is-on', index === current));
    dots.forEach((dot, index) => dot.setAttribute('aria-current', index === current ? 'step' : 'false'));
    back.setAttribute('aria-disabled', String(current === 0));
    next.setAttribute('aria-disabled', String(current === last));
    play.textContent = timer ? '멈춤' : current === last ? '처음부터' : '재생';
  }

  function show(index: number) {
    if (index >= 0 && index < scenes.length && index !== current) {
      current = index;
      spoken.textContent = `${titleOf(scenes[index])}. ${textOf(scenes[index])}`;
    }
    draw();
  }

  function stop() {
    window.clearTimeout(timer);
    timer = 0;
  }

  function go(index: number) {
    stop();
    show(index);
  }

  function playOn() {
    // Longer scenes stay up longer.
    timer = window.setTimeout(() => {
      timer = 0;
      show(current + 1);
      if (current === scenes.length - 1) return;
      playOn();
      draw();
    }, 1400 + textOf(scenes[current]).length * 45);
  }

  play.addEventListener('click', () => {
    if (timer) {
      stop();
    } else {
      if (current === scenes.length - 1) show(0);
      playOn();
    }
    draw();
  });
  back.addEventListener('click', () => go(current - 1));
  next.addEventListener('click', () => go(current + 1));
  dots.forEach((dot, index) => dot.addEventListener('click', () => go(index)));
  bar.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const targets: Record<string, number> = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: scenes.length - 1,
    };
    if (!(event.key in targets)) return;
    event.preventDefault();
    go(targets[event.key]);
    dots[current].focus();
  });

  figure.append(bar, spoken);
  draw();
}

function timeline(figure: HTMLElement) {
  const { length = '1', unit = '', handle = '', start = '0' } = figure.dataset;
  const results = Array.from(figure.querySelectorAll<HTMLElement>('.result'));
  const cuts = Array.from(figure.querySelectorAll('.track__line'), (line) => {
    const cut = document.createElement('span');
    cut.className = 'cut';
    line.append(cut);
    return cut;
  });
  const { slider, time, range } = sliderFor(handle, Number(length), 0.5, Number(start));

  function draw() {
    const now = Number(range.value);
    const shown = results.filter((result) => {
      const [from, to] = [Number(result.dataset.from), Number(result.dataset.to)];
      const on = now >= from && (now < to || (now === to && to === Number(length)));
      result.classList.toggle('is-on', on);
      return on;
    });
    for (const cut of cuts) cut.style.left = `${(now / Number(length)) * 100}%`;
    time.textContent = `${now}${unit}`;
    const spoken = shown.map((result) => {
      const track = result.closest('.track')?.querySelector('.track__title')?.textContent;
      return `${track}: ${result.querySelector('.stamp')?.textContent}`;
    });
    range.setAttribute('aria-valuetext', `${now}${unit}. ${spoken.join(', ')}`);
  }

  range.addEventListener('input', draw);
  figure.querySelector('.track')?.before(slider);
  draw();
}

const still = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Shows one state at a time. Bars and dots glide from where they stood in the state before. */
function states(figure: HTMLElement) {
  const { control, name = '' } = figure.dataset;
  const all = Array.from(figure.querySelectorAll<HTMLElement>('.state'));
  const nameOf = (state: HTMLElement) => state.querySelector<HTMLElement>('.state__name')!;
  const pieces = all.map((state) => Array.from(state.querySelectorAll<HTMLElement>('.runs__line, .bars__line')));
  const spoken = document.createElement('p');
  spoken.className = 'visually-hidden';
  spoken.setAttribute('role', 'status');
  let current = 0;

  function glide(from: number, to: number) {
    if (still.matches) return;
    pieces[to].forEach((line, index) => {
      for (const kind of ['.runs__span', '.runs__start', '.bars__bar']) {
        const [before, after] = [pieces[from][index], line].map((one) => one?.querySelector<HTMLElement>(kind));
        if (!after) continue;
        const place = ({ style: { left, width } }: HTMLElement) => (width ? { left, width } : { left });
        const start = before ? place(before) : { opacity: 0 };
        const end = before ? place(after) : { opacity: 1 };
        after.animate([start, end], { duration: 320, easing: 'ease' });
      }
    });
  }

  function show(index: number, speak = true) {
    if (index !== current) glide(current, index);
    current = index;
    all.forEach((state, at) => state.classList.toggle('is-on', at === index));
    const notes = Array.from(all[index].querySelectorAll('.bars__note, .bars__text, .bars__value'), (note) => note.textContent);
    if (speak) spoken.textContent = notes.join(' ');
  }

  if (control === 'slider') {
    const { slider, time, range } = sliderFor(name, all.length - 1, 1, 0);
    const draw = (speak = true) => {
      const index = Number(range.value);
      time.textContent = nameOf(all[index]).textContent;
      range.setAttribute('aria-valuetext', time.textContent ?? '');
      show(index, speak);
    };
    range.addEventListener('input', () => draw());
    all[0].parentElement!.before(slider);
    draw(false);
  } else {
    const choices = document.createElement('div');
    choices.className = 'choices';
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', name);
    const buttons = all.map((state, index) => {
      const choice = button('choice', '');
      const words = document.createElement('span');
      words.append(...nameOf(state).cloneNode(true).childNodes);
      choice.append(words);
      choice.addEventListener('click', () => pick(index));
      return choice;
    });
    const pick = (index: number, speak = true) => {
      buttons.forEach((choice, at) => choice.setAttribute('aria-pressed', String(at === index)));
      show(index, speak);
    };
    const title = document.createElement('p');
    title.className = 'slider__name';
    title.textContent = name;
    choices.append(...buttons);
    all[0].parentElement!.before(title, choices);
    pick(0, false);
  }
  figure.append(spoken);
}

/** Days fill up as the clock moves, and a run starts once its days are over. */
function clock(figure: HTMLElement) {
  const { clock: name = '', start = '0' } = figure.dataset;
  const days = (figure.dataset.days ?? '').split(',');
  const { slider, time, range } = sliderFor(name, days.length, 0.25, Number(start));
  const play = button('visual__play', '재생');
  let playing = 0;
  const rows = Array.from(figure.querySelectorAll<HTMLElement>('.runs__line'), (line) => {
    const cut = document.createElement('span');
    cut.className = 'cut';
    line.append(cut);
    const word = document.createElement('p');
    word.className = 'bars__value';
    line.after(word);
    const span = line.querySelector<HTMLElement>('.runs__span');
    const dot = line.querySelector<HTMLElement>('.runs__start')!;
    const from = parseFloat(span?.style.left ?? '0');
    return { cut, word, span, dot, from, to: from + parseFloat(span?.style.width ?? '0') };
  });
  figure.querySelector<HTMLElement>('[style*="--columns"]')!.style.setProperty(
    '--columns',
    `${figure.querySelector<HTMLElement>('[style*="--columns"]')!.style.getPropertyValue('--columns')} 4.6em`
  );

  function draw(now = Number(range.value)) {
    const place = (now / days.length) * 100;
    const day = Math.min(Math.floor(now), days.length - 1);
    time.textContent = now === days.length ? `${days[day]} 24시` : `${days[day]} ${Math.floor((now - day) * 24)}시`;
    const words = rows.map(({ cut, word, span, dot, from, to }) => {
      cut.style.left = `${place}%`;
      const starts = place >= parseFloat(dot.style.left);
      dot.style.visibility = starts ? 'visible' : 'hidden';
      if (span) span.style.width = `${Math.max(0, Math.min(place, to) - from)}%`;
      word.textContent = starts ? '실행' : place > from ? '쌓이는 중' : '시작 전';
      return `${word.previousElementSibling?.previousElementSibling?.textContent} ${word.textContent}`;
    });
    range.setAttribute('aria-valuetext', `${time.textContent}. ${words.join(', ')}`);
  }

  function stop() {
    cancelAnimationFrame(playing);
    playing = 0;
    play.textContent = Number(range.value) === days.length ? '처음부터' : '재생';
  }

  play.addEventListener('click', () => {
    if (playing) return stop();
    const from = Number(range.value) === days.length ? 0 : Number(range.value);
    let began = 0;
    const move = (at: number) => {
      began ||= at;
      const now = Math.min(from + (at - began) / 1800, days.length);
      range.value = String(now);
      draw(now);
      if (now === days.length) return stop();
      playing = requestAnimationFrame(move);
    };
    play.textContent = '멈춤';
    playing = requestAnimationFrame(move);
  });
  range.addEventListener('input', () => {
    stop();
    draw();
  });
  const top = document.createElement('div');
  top.className = 'clock';
  top.append(slider, play);
  figure.querySelector('.bars')!.before(top);
  draw();
}

for (const figure of document.querySelectorAll<HTMLElement>('[data-visual]')) {
  if (figure.dataset.visual === 'steps') steps(figure);
  else if (figure.dataset.visual === 'timeline') timeline(figure);
  else if (figure.dataset.control) states(figure);
  else if (figure.dataset.clock) clock(figure);
  figure.classList.add('is-live');
}
