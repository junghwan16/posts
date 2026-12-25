import { button, draw, make, status } from './controls';
import { MOVE, REST, glide, play } from './motion';

const MARKS = { true: 'M3.2 8.6 6.6 12l6.4-7.6', false: 'M4 4l8 8M12 4l-8 8' };

/** The answers become buttons. A wrong one shakes its head and says why, and the rest stay open. */
export function quiz(figure: HTMLElement) {
  const spoken = status();
  const answers = Array.from(figure.querySelectorAll<HTMLElement>('.answer'), (answer) => {
    const label = answer.querySelector<HTMLElement>('.answer__label')!;
    const why = answer.querySelector<HTMLElement>('.answer__why')!;
    const right = answer.dataset.right === 'true';
    const pick = button('answer__pick', '');
    const words = make('span', 'answer__words');
    words.append(...label.childNodes);
    const mark = draw('svg', { viewBox: '0 0 16 16', class: 'answer__mark', 'aria-hidden': 'true' });
    const line = draw('path', { d: MARKS[`${right}`], fill: 'none' });
    mark.append(line);
    pick.append(words, mark);
    pick.setAttribute('aria-pressed', 'false');
    const fold = make('div', 'answer__fold');
    why.replaceWith(fold);
    fold.append(why);
    label.replaceWith(pick);
    const height = glide(0, (value) => (fold.style.height = `${Math.max(value, 0)}px`), REST);
    return { answer, pick, why, fold, line, height, right };
  });
  for (const { answer, pick, why, fold, line, height, right } of answers) {
    pick.addEventListener('click', () => {
      spoken.textContent = why.textContent;
      if (answer.classList.contains('is-picked')) return;
      answer.classList.add('is-picked');
      pick.setAttribute('aria-pressed', 'true');
      // Once it is open, let it follow the width of the page.
      height.to(why.offsetHeight, REST, { done: () => (fold.style.height = 'auto') });
      play(line, { draw: [0, 1] }, { type: 'keyframes', duration: 0.28, ease: 'easeOut' });
      if (right) {
        figure.classList.add('is-solved');
        play(pick, { scale: [0.985, 1] }, { ...MOVE, bounce: 0.45 });
      } else {
        play(pick, { x: [0, -6, 5, -3, 1, 0] }, { type: 'keyframes', duration: 0.36, ease: 'easeOut' });
      }
    });
  }
  figure.append(spoken);
}
