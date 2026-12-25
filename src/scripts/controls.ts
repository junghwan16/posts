// The parts that the pictures in posts are worked with. Styles in src/styles/visuals.css.

export function button(className: string, text: string, label?: string) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = text;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

export function sliderFor(name: string, max: number, step: number, value: number) {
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

/** A row of choices, one of them on. */
export function choicesFor(name: string, labels: (string | Node)[], pick: (index: number) => void, start = 0) {
  const group = document.createElement('div');
  group.className = 'choices';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', name);
  const title = document.createElement('p');
  title.className = 'slider__name';
  title.textContent = name;
  const turn = (index: number) => buttons.forEach((choice, at) => choice.setAttribute('aria-pressed', String(at === index)));
  const buttons = labels.map((label, index) => {
    const choice = button('choice', '');
    const words = document.createElement('span');
    words.append(typeof label === 'string' ? label : label.cloneNode(true));
    choice.append(words);
    choice.addEventListener('click', () => {
      turn(index);
      pick(index);
    });
    return choice;
  });
  turn(start);
  group.append(...buttons);
  return { title, group, turn };
}

/** Read out by screen readers whenever its text changes. */
export function status() {
  const spoken = document.createElement('p');
  spoken.className = 'visually-hidden';
  spoken.setAttribute('role', 'status');
  return spoken;
}

export function make<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export const code = (text: string) => make('code', '', text);

export const still = window.matchMedia('(prefers-reduced-motion: reduce)');
