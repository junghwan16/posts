// Posts on X, shown on /ai/ as X's own cards. Nothing is asked of X until the page is up,
// and then only for the cards the reader is coming to. Without them, the link that was there stays.
type Widgets = {
  ready(then: () => void): void;
  widgets: { createTweet(id: string, into: HTMLElement, options: Record<string, unknown>): Promise<HTMLElement | undefined> };
};

let loading: Promise<Widgets> | undefined;
const load = () =>
  (loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://platform.twitter.com/widgets.js';
    script.async = true;
    script.onload = () => {
      const x = (window as unknown as { twttr: Widgets }).twttr;
      x.ready(() => resolve(x));
    };
    script.onerror = reject;
    document.head.append(script);
  }));

const near = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      near.unobserve(target);
      void show(target as HTMLElement);
    }
  },
  { rootMargin: '800px 0px' }
);

async function show(card: HTMLElement) {
  try {
    const x = await load();
    const post = await x.widgets.createTweet(card.dataset.post!, card, {
      conversation: 'none',
      dnt: true,
      lang: 'ko',
      theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    });
    if (post) card.querySelector('.tip__source')!.remove();
  } catch {
    // X is blocked or away: the link stays.
  }
}

const start = () => document.querySelectorAll('.tip__card[data-post]').forEach((card) => near.observe(card));
if (document.readyState === 'complete') start();
else window.addEventListener('load', start, { once: true });
