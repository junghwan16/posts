// Controls for the blocks drawn by src/markdown/visuals.mjs. The words are already on the page.

function button(className: string, text: string, label?: string) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = text;
  if (label) node.setAttribute('aria-label', label);
  return node;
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
  bar.append(back, ...dots, next);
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

  figure.querySelector('.visual__head')?.append(play);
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
  const slider = document.createElement('label');
  slider.className = 'slider';
  const time = document.createElement('span');
  time.className = 'slider__time';
  const name = document.createElement('span');
  name.className = 'slider__name';
  name.append(`${handle} `, time);
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = length;
  range.step = '0.5';
  range.value = start;
  range.setAttribute('aria-label', handle);
  slider.append(name, range);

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

for (const figure of document.querySelectorAll<HTMLElement>('[data-visual]')) {
  if (figure.dataset.visual === 'steps') steps(figure);
  else timeline(figure);
  figure.classList.add('is-live');
}
