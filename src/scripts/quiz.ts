import { button, status } from './controls';

/** The answers become buttons, and only the picked one says why. */
export function quiz(figure: HTMLElement) {
  const spoken = status();
  const answers = Array.from(figure.querySelectorAll<HTMLElement>('.answer'), (answer) => {
    const label = answer.querySelector<HTMLElement>('.answer__label')!;
    const why = answer.querySelector<HTMLElement>('.answer__why')!;
    const pick = button('choice answer__pick', '');
    const words = document.createElement('span');
    words.append(...label.childNodes);
    pick.append(words);
    pick.setAttribute('aria-pressed', 'false');
    label.replaceWith(pick);
    return { answer, pick, why };
  });
  for (const { answer, pick, why } of answers) {
    pick.addEventListener('click', () => {
      for (const other of answers) {
        const on = other.answer === answer;
        other.pick.setAttribute('aria-pressed', String(on));
        other.answer.classList.toggle('is-picked', on);
      }
      spoken.textContent = why.textContent;
    });
  }
  figure.append(spoken);
}
