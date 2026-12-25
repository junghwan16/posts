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
    if (!frame) frame = window.requestAnimationFrame(updateCurrentSection);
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

const LANG_LABELS: Record<string, string> = { plaintext: 'text', mmd: 'mermaid' };
const clipboard = navigator.clipboard;

if (clipboard) {
  for (const pre of document.querySelectorAll<HTMLPreElement>('.prose pre')) {
    const block = document.createElement('div');
    block.className = 'code-block';

    const toolbar = document.createElement('div');
    toolbar.className = 'code-block__toolbar';

    const lang = document.createElement('span');
    lang.className = 'code-block__lang';
    const rawLang = pre.dataset.language ?? '';
    lang.textContent = LANG_LABELS[rawLang] ?? (rawLang || 'text');

    const actions = document.createElement('div');
    actions.className = 'code-block__actions';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-code';
    for (const [name, words] of [['start', '복사'], ['done', '복사됨']]) {
      const span = document.createElement('span');
      span.className = `copy-code__${name}`;
      span.textContent = words;
      button.append(span);
    }
    const isText = rawLang === 'text' || rawLang === 'markdown';
    button.setAttribute('aria-label', isText ? '내용 복사' : '코드 복사');

    const status = document.createElement('span');
    status.className = 'code-block__status';
    status.setAttribute('role', 'status');

    let resetTimer: number;
    let copyAttempt = 0;

    button.addEventListener('click', async () => {
      const attempt = ++copyAttempt;
      window.clearTimeout(resetTimer);
      try {
        await clipboard.writeText(pre.textContent ?? '');
        if (attempt !== copyAttempt) return;
        // The button shows it, the status only says it.
        status.classList.add('visually-hidden');
        status.textContent = '복사됨';
        button.classList.add('is-done');
        resetTimer = window.setTimeout(() => {
          button.classList.remove('is-done');
          status.textContent = '';
        }, 2000);
      } catch {
        if (attempt !== copyAttempt) return;
        button.classList.remove('is-done');
        status.classList.remove('visually-hidden');
        status.textContent = '직접 선택해 복사하세요.';
      }
    });

    pre.before(block);
    actions.append(status, button);
    toolbar.append(lang, actions);
    block.append(toolbar, pre);
  }
}
