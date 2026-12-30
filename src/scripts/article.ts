import './copy';
import { slider } from './slider';

const toc = document.querySelector<HTMLDetailsElement>('.article-toc');
const rail = document.querySelector<HTMLElement>('.toc-rail');

if (toc && rail) {
  const mobileLinks = new Map(
    Array.from(toc.querySelectorAll<HTMLAnchorElement>('[data-toc-link]'), (link) => [link.hash, link])
  );
  const sections = Array.from(rail.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')).flatMap((link) => {
    const heading = document.getElementById(link.dataset.tocLink ?? '');
    if (!heading) return [];
    heading.tabIndex = -1;
    return [{ heading, link, mobileLink: mobileLinks.get(link.hash) }];
  });
  let activeSection: (typeof sections)[number] | undefined;
  let frame = 0;
  /** A phone shows the contents only while they are open, so there is nothing to keep up with while it scrolls. */
  const wide = window.matchMedia('(min-width: 68rem)');

  toc.addEventListener('toggle', scheduleUpdate);
  toc.addEventListener('click', (event) => {
    if (
      event instanceof MouseEvent &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey &&
      event.target instanceof Element &&
      event.target.closest('[data-toc-link]')
    ) {
      toc.classList.add('is-instant');
      toc.open = false;
      window.setTimeout(() => toc.classList.remove('is-instant'), 50);
    }
  });

  const dot = document.createElement('span');
  dot.className = 'toc-rail__dot';
  dot.setAttribute('aria-hidden', 'true');
  rail.querySelector('.toc-list')?.append(dot);
  const slide = slider(dot);
  function moveDot() {
    const link = activeSection?.link;
    if (!link || !link.offsetHeight) return slide(undefined);
    // Level with the first line of the link
    const { paddingTop, lineHeight, paddingLeft } = getComputedStyle(link);
    const line = parseFloat(paddingTop) + parseFloat(lineHeight) / 2;
    slide({ x: parseFloat(paddingLeft) - 11, y: link.offsetTop + line - dot.offsetHeight / 2 });
  }

  function revealCurrentLink() {
    if (!rail || !rail.clientHeight || !activeSection) return;
    const bounds = rail.getBoundingClientRect();
    const link = activeSection.link.getBoundingClientRect();
    if (link.top < bounds.top) rail.scrollTop -= bounds.top - link.top;
    else if (link.bottom > bounds.bottom) rail.scrollTop += link.bottom - bounds.bottom;
  }

  function updateCurrentSection() {
    frame = 0;
    const firstHeading = sections[0]?.heading;
    if (!firstHeading) return;

    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const atEnd = maxScroll > 0 && window.scrollY >= maxScroll - 1;
    const threshold = atEnd
      ? window.innerHeight
      : parseFloat(getComputedStyle(firstHeading).scrollMarginTop) + 16;
    let currentSection: typeof activeSection;
    for (const section of sections) {
      const top = section.heading.getBoundingClientRect().top;
      if (top > threshold) break;
      currentSection = section;
      // Near the end, the browser may be unable to scroll an anchor to the top.
      if (atEnd && top >= 0 && section.link.hash === window.location.hash) break;
    }

    if (currentSection === activeSection) return;
    activeSection?.link.removeAttribute('aria-current');
    activeSection?.mobileLink?.removeAttribute('aria-current');
    currentSection?.link.setAttribute('aria-current', 'location');
    currentSection?.mobileLink?.setAttribute('aria-current', 'location');
    activeSection = currentSection;
    moveDot();
    revealCurrentLink();
  }

  function scheduleUpdate() {
    if (!frame && (wide.matches || toc!.open)) frame = window.requestAnimationFrame(updateCurrentSection);
  }

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('hashchange', scheduleUpdate);
  window.addEventListener('resize', () => {
    scheduleUpdate();
    moveDot();
    revealCurrentLink();
  });
  document.fonts.ready.then(() => {
    scheduleUpdate();
    moveDot();
  });
  scheduleUpdate();
}
