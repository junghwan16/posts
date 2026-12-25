// Small movements on every page. Kept free of the motion package, which only posts with pictures load.
import { slider } from './slider';

/* The row under the pointer lights up, and the light slides along with it. */
if (window.matchMedia('(hover: hover)').matches) {
  for (const list of document.querySelectorAll<HTMLElement>('.post-list')) {
    const rows = list.querySelectorAll<HTMLElement>('.post-list__link');
    if (!rows.length) continue;
    const glow = document.createElement('li');
    glow.className = 'glow';
    glow.setAttribute('aria-hidden', 'true');
    list.append(glow);
    list.classList.add('has-glow');
    const slide = slider(glow);
    const light = (row: HTMLElement) => slide({ y: row.offsetTop, height: row.offsetHeight });
    for (const row of rows) {
      row.addEventListener('pointerenter', () => light(row));
      row.addEventListener('focus', () => row.matches(':focus-visible') && light(row));
      row.addEventListener('blur', () => slide(undefined));
    }
    list.addEventListener('pointerleave', () => slide(undefined));
  }
}

/* A link to a place on the same page scrolls there. Everything else (loading, going back, searching) still jumps. */
const root = document.documentElement;
let timer = 0;
const arrived = () => {
  window.clearTimeout(timer);
  root.classList.remove('is-gliding');
};
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element) || !event.target.closest('a[href^="#"]')) return;
  root.classList.add('is-gliding');
  window.clearTimeout(timer);
  timer = window.setTimeout(arrived, 1500);
});
document.addEventListener('scrollend', arrived);
