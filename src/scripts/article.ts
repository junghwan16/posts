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
      toc.open = false;
    }
  });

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
    revealCurrentLink();
  }

  function scheduleUpdate() {
    if (!frame) frame = window.requestAnimationFrame(updateCurrentSection);
  }

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('hashchange', scheduleUpdate);
  window.addEventListener('resize', () => {
    scheduleUpdate();
    revealCurrentLink();
  });
  document.fonts.ready.then(scheduleUpdate);
  scheduleUpdate();
}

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
    lang.textContent = rawLang && rawLang !== 'plaintext' ? rawLang : 'text';

    const actions = document.createElement('div');
    actions.className = 'code-block__actions';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-code';
    button.textContent = '복사';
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
        status.textContent = '복사됨';
        resetTimer = window.setTimeout(() => {
          status.textContent = '';
        }, 2000);
      } catch {
        if (attempt !== copyAttempt) return;
        status.textContent = '직접 선택해 복사하세요.';
      }
    });

    pre.before(block);
    actions.append(status, button);
    toolbar.append(lang, actions);
    block.append(toolbar, pre);
  }
}

/* Reader settings: theme and text size, remembered across visits. */

const THEMES = { paper: '#faf9f5', sepia: '#f4ecd8', night: '#151412' } as const;
type Theme = keyof typeof THEMES;
const SIZE_MIN = 0;
const SIZE_MAX = 4;
const SIZE_DEFAULT = 2;

const root = document.documentElement;
const readerToggle = document.querySelector<HTMLButtonElement>('.reader-toggle');
const readerPanel = document.getElementById('reader-settings');

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the choice still applies to this page.
  }
}

function currentSize(): number {
  const size = Number(root.dataset.size ?? SIZE_DEFAULT);
  return Number.isInteger(size) ? size : SIZE_DEFAULT;
}

if (readerToggle && readerPanel) {
  const themeButtons = Array.from(
    readerPanel.querySelectorAll<HTMLButtonElement>('[data-theme-choice]')
  );
  const sizeButtons = Array.from(readerPanel.querySelectorAll<HTMLButtonElement>('[data-size-step]'));
  const meterDots = Array.from(readerPanel.querySelectorAll<HTMLElement>('.reader-size__meter > span'));

  function render() {
    const theme = root.dataset.theme ?? 'paper';
    for (const button of themeButtons) {
      button.setAttribute('aria-checked', String(button.dataset.themeChoice === theme));
    }
    const size = currentSize();
    meterDots.forEach((dot, index) => dot.classList.toggle('is-on', index <= size));
    for (const button of sizeButtons) {
      const step = Number(button.dataset.sizeStep);
      button.disabled = step < 0 ? size <= SIZE_MIN : size >= SIZE_MAX;
    }
  }

  function setTheme(theme: Theme) {
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[theme]);
    store('reader-theme', theme);
    render();
  }

  function setSize(size: number) {
    const next = Math.min(SIZE_MAX, Math.max(SIZE_MIN, size));
    if (next === SIZE_DEFAULT) delete root.dataset.size;
    else root.dataset.size = String(next);
    store('reader-size', String(next));
    render();
  }

  function setOpen(open: boolean) {
    readerPanel!.hidden = !open;
    readerToggle!.setAttribute('aria-expanded', String(open));
  }

  readerToggle.hidden = false;
  readerToggle.addEventListener('click', () => setOpen(readerPanel.hidden));

  for (const button of themeButtons) {
    button.addEventListener('click', () => {
      const choice = button.dataset.themeChoice;
      if (choice && choice in THEMES) setTheme(choice as Theme);
    });
  }

  for (const button of sizeButtons) {
    button.addEventListener('click', () => setSize(currentSize() + Number(button.dataset.sizeStep)));
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !readerPanel.hidden) {
      setOpen(false);
      readerToggle.focus();
    }
  });

  render();
}

/* Kindle-style status line: minutes left and percent read. */

const article = document.querySelector<HTMLElement>('.article-column');
const prose = document.querySelector<HTMLElement>('.prose');
const status = document.querySelector<HTMLElement>('.reading-status');

if (article && prose && status) {
  const totalMinutes = Number(article.dataset.readingMinutes) || 1;
  const left = status.querySelector<HTMLElement>('.reading-status__left')!;
  const right = status.querySelector<HTMLElement>('.reading-status__right')!;
  let statusFrame = 0;

  function updateStatus() {
    statusFrame = 0;
    const rect = prose!.getBoundingClientRect();
    const seen = window.innerHeight - rect.top;
    const progress = Math.min(1, Math.max(0, seen / rect.height));
    const percent = Math.round(progress * 100);
    const minutesLeft = Math.ceil(totalMinutes * (1 - progress));
    left.textContent = minutesLeft > 0 ? `약 ${minutesLeft}분 남음` : '다 읽었어요';
    right.textContent = `${percent}%`;
  }

  function scheduleStatus() {
    if (!statusFrame) statusFrame = window.requestAnimationFrame(updateStatus);
  }

  status.hidden = false;
  window.addEventListener('scroll', scheduleStatus, { passive: true });
  window.addEventListener('resize', scheduleStatus);
  document.fonts.ready.then(scheduleStatus);
  updateStatus();
}
