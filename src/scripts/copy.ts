/* The copy button above every code block */
const clipboard = navigator.clipboard;

if (clipboard) {
  // The bar is on the page already (src/markdown/code.mjs). Without a clipboard there is nothing to press.
  for (const toolbar of document.querySelectorAll<HTMLElement>('.code-block__toolbar')) {
    const pre = toolbar.nextElementSibling as HTMLPreElement;
    const rawLang = pre.dataset.language ?? '';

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

    actions.append(status, button);
    toolbar.append(actions);
  }
}

export {};
