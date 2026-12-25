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

/* The next page is fetched while the reader is still deciding, so it opens at once: whatever is in view once this
   page has settled, and anything else as soon as a finger lands on it. Only the page itself, about ten kilobytes. */
const fetched = new Set([window.location.pathname]);
const hints = document.createElement('link').relList?.supports?.('prefetch');
function fetchAhead(link: HTMLAnchorElement) {
  const { origin, pathname, href } = link;
  if (origin !== window.location.origin || !pathname.endsWith('/') || fetched.has(pathname)) return;
  fetched.add(pathname);
  if (!hints) return void fetch(href, { priority: 'low' }).catch(() => fetched.delete(pathname));
  const hint = document.createElement('link');
  hint.rel = 'prefetch';
  hint.href = href;
  document.head.append(hint);
}
const linkAt = (event: Event) => event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
// With a listener for touches, iPhones also show what is being pressed (:active).
for (const type of ['touchstart', 'pointerover'] as const) {
  document.addEventListener(
    type,
    (event) => {
      const link = linkAt(event);
      if (link) fetchAhead(link);
    },
    { passive: true }
  );
}
const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
if (!connection?.saveData && 'IntersectionObserver' in window) {
  const watch = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watch.unobserve(target);
      fetchAhead(target as HTMLAnchorElement);
    }
  });
  const start = () => window.setTimeout(() => document.querySelectorAll('.post-list__link, .post-nav__link').forEach((link) => watch.observe(link)), 800);
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
