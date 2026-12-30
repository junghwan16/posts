// The tips on /ai/: a name shows one person's tips, prompts open where they are, and j/k go from tip to tip.
const tips = [...document.querySelectorAll<HTMLElement>('.tip')];
const tags = document.querySelector<HTMLElement>('.feed-tags')!;
tags.hidden = false;

/** The address keeps the name, or points at one tip. */
function follow() {
  const id = decodeURIComponent(location.hash.slice(1));
  const picked = tips.some((tip) => tip.dataset.tag === id) ? id : 'all';
  for (const tip of tips) tip.hidden = picked !== 'all' && tip.dataset.tag !== picked;
  for (const tag of tags.querySelectorAll('a')) {
    if (tag.hash === `#${picked}`) tag.setAttribute('aria-current', 'true');
    else tag.removeAttribute('aria-current');
  }
  const tip = tips.find((tip) => tip.id === id);
  if (tip) tip.scrollIntoView();
  else if (tags.getBoundingClientRect().top < 0) tags.scrollIntoView({ behavior: 'instant' });
}
window.addEventListener('hashchange', follow);
if (location.hash) follow();

document.querySelector('.feed')!.addEventListener('click', (event) => {
  const target = event.target as Element;
  const tip = target.closest<HTMLElement>('.tip');
  const more = tip?.querySelector<HTMLElement>('.tip__more');
  if (!tip || !more) return;
  const open = tip.classList.contains('is-open');
  // A prompt that is cut short opens when it is pressed, too.
  if (target !== more && (open || !target.closest('pre'))) return;
  tip.classList.toggle('is-open', !open);
  more.setAttribute('aria-expanded', String(!open));
  more.textContent = open ? '더 보기' : '접기';
  more.setAttribute('aria-label', `${more.textContent}: ${tip.querySelector('.tip__title')!.textContent}`);
  if (open && tip.getBoundingClientRect().top < 0) tip.scrollIntoView();
});

document.addEventListener('keydown', (event) => {
  if ((event.key !== 'j' && event.key !== 'k') || event.metaKey || event.ctrlKey || event.altKey) return;
  // From the tip at the top of the screen, wherever the reader has scrolled to.
  const seen = tips.filter((tip) => !tip.hidden);
  const at = seen.findIndex((tip) => tip.getBoundingClientRect().bottom > 1);
  const top = seen[at]?.getBoundingClientRect().top ?? 0;
  const next = event.key === 'j' ? (top > 1 ? at : at + 1) : top < -1 ? at : at - 1;
  const tip = seen[Math.max(0, Math.min(next, seen.length - 1))];
  tip.focus({ preventScroll: true });
  tip.scrollIntoView();
});
