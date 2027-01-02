// The reader's own numbers: what goes in, and what follows from it. The sums come from the post (```try).
import { button, choicesFor, make, status } from './controls';
import { cutTo, digits, fill, fits, share, words } from './formula.mjs';
import { arrive, clamp, glide, swap } from './motion';

type Sum = number | string | Sum[];
type Input = { name: string; label: string; start: number; choices?: number[]; low: number; high: number; step: number };
type Sums = { inputs: Input[]; sums: [string, Sum][]; rows: [Sum, Sum, Sum[]][]; notes: [Sum | null, Sum[]][] };

/** − and + around a number that can also be typed. The arrow keys work as on the buttons. */
function stepperFor({ label, low, high, step, start }: Input, pick: (value: number) => void) {
  const root = make('div', 'stepper');
  const less = button('stepper__turn', '−', `${label} 줄이기`);
  const more = button('stepper__turn', '+', `${label} 늘리기`);
  const number = make('input', 'stepper__number');
  Object.assign(number, { type: 'text', inputMode: 'decimal', autocomplete: 'off', enterKeyHint: 'done' });
  number.setAttribute('role', 'spinbutton');
  number.setAttribute('aria-label', label);
  number.setAttribute('aria-valuemin', String(low));
  number.setAttribute('aria-valuemax', String(high));
  let value = start;

  function set(next: number, typed = false) {
    const changed = next !== value;
    value = next;
    // What is being typed stays as it is: "1." is on its way to 1.5.
    if (!typed) number.value = String(value);
    number.setAttribute('aria-valuenow', String(value));
    less.setAttribute('aria-disabled', String(value <= low));
    more.setAttribute('aria-disabled', String(value >= high));
    if (changed) pick(value);
  }
  /** To the next whole step that way, also from a number in between. */
  function turn(way: 1 | -1) {
    const at = value / step;
    const next = way > 0 ? Math.floor(at + 1e-9) + 1 : Math.ceil(at - 1e-9) - 1;
    set(clamp(Number((next * step).toFixed(6)), low, high));
  }
  less.addEventListener('click', () => turn(-1));
  more.addEventListener('click', () => turn(1));
  number.addEventListener('focus', () => number.select());
  number.addEventListener('input', () => {
    const typed = Number(number.value.trim().replace(',', '.'));
    if (number.value.trim() && typed >= low && typed <= high) set(typed, true);
  });
  // Left with something that is no number, or one out of reach, it goes back to the nearest that works.
  number.addEventListener('blur', () => {
    const typed = Number(number.value.trim().replace(',', '.'));
    set(number.value.trim() && Number.isFinite(typed) ? clamp(typed, low, high) : value);
  });
  number.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const keys: Record<string, () => void> = { ArrowUp: () => turn(1), ArrowDown: () => turn(-1), Enter: () => number.blur() };
    if (!(event.key in keys)) return;
    event.preventDefault();
    keys[event.key]();
  });
  set(start);
  root.append(less, number, more);
  return { title: make('p', 'control__name', label), group: root };
}

export default function tryOut(figure: HTMLElement) {
  const { inputs, sums, rows, notes }: Sums = JSON.parse(figure.dataset.sums!);
  const given = Object.fromEntries(inputs.map(({ name, start }) => [name, start]));
  const told = Array.from(figure.querySelectorAll<HTMLElement>('.try__notes > p'));
  const ends = Array.from(figure.querySelectorAll<HTMLElement>('.bars__value'));
  const first = fill(given, sums);
  const bars = Array.from(figure.querySelectorAll<HTMLElement>('.try__bar'), (bar, index) =>
    glide(share(rows[index][0], rows[index][1], first), (part) => (bar.style.clipPath = cutTo(clamp(part, 0, 100))))
  );
  // Only printed: what the controls are set to.
  const set = Array.from(figure.querySelectorAll<HTMLElement>('.try__given b'));
  const spoken = status();
  let shown = fits(notes, first);

  function draw() {
    const values = fill(given, sums);
    inputs.forEach(({ name }, index) => (set[index].textContent = digits(given[name])));
    rows.forEach(([bar, whole, value], index) => {
      bars[index].to(share(bar, whole, values));
      swap(ends[index], words(value, values));
    });
    const now = fits(notes, values);
    swap(told[now], words(notes[now][1], values));
    if (now !== shown) {
      told[shown].classList.remove('is-on');
      told[now].classList.add('is-on');
      arrive(told[now]);
      shown = now;
    }
    spoken.textContent = told[now].textContent;
  }

  const controls = figure.querySelector<HTMLElement>('.controls')!;
  controls.replaceChildren(
    ...inputs.flatMap((input) => {
      const pick = (value: number) => {
        given[input.name] = value;
        draw();
      };
      const { choices } = input;
      const { title, group } = choices
        ? choicesFor(input.label, choices.map(digits), (index) => pick(choices[index]), choices.indexOf(input.start))
        : stepperFor(input, pick);
      return [title, group];
    })
  );
  controls.removeAttribute('aria-hidden');
  figure.append(spoken);
}
