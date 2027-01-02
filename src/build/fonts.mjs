// Cuts the fonts down to the letters the blog really uses, once per build, and serves them with the pages.
//
// Every page gets one file with the letters that most pages share, kept by the browser from page to page,
// and one with the few that only this page needs. New posts need nothing: their letters are found here.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parse } from 'node-html-parser';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const SANS = 'Pretendard Variable';
const NOTE = 'Nanum Gothic Coding';
const MONO = 'IBM Plex Mono';
const nanum = (weight) => `@fontsource/nanum-gothic-coding/files/nanum-gothic-coding-korean-${weight}-normal.woff2`;
const plex = (weight) => `@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-${weight}-normal.woff2`;
const SOURCES = [
  // The blog uses weights 400 to 700, so the rest of the range is left out too.
  { family: SANS, weight: '400 700', file: 'pretendard/dist/web/variable/woff2/PretendardVariable.woff2', axes: { wght: { min: 400, max: 700 } } },
  { family: NOTE, weight: 400, file: nanum(400) },
  { family: NOTE, weight: 700, file: nanum(700) },
  { family: MONO, weight: 400, file: plex(400) },
  { family: MONO, weight: 600, file: plex(600) },
];
/** The package keeps these two in files of their own. */
const ARROWS = { '←': 103, '→': 110 };
/** On this many pages or more, a letter goes into the shared file. */
const SHARED = 3;

/** Letters whose font does not depend on the page: digits and signs that scripts write */
const ASCII = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('');

const letters = (text) => new Set(Array.from(text).filter((letter) => letter >= ' '));
const inOrder = (set) => [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 10);

/** U+41-5A and so on, so the browser only asks for a file when the page has one of its letters. */
function rangeOf(set) {
  const runs = [];
  for (const letter of inOrder(set)) {
    const code = letter.codePointAt(0);
    const run = runs.at(-1);
    if (run?.[1] === code - 1) run[1] = code;
    else runs.push([code, code]);
  }
  const hex = (code) => code.toString(16).toUpperCase();
  return runs.map(([from, to]) => (from === to ? `U+${hex(from)}` : `U+${hex(from)}-${hex(to)}`)).join(',');
}

/** The selectors in the styles that ask for one of the fonts by its variable */
function selectorsOf(css, name) {
  return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, , rules]) => new RegExp(`font(-family)?:[^;]*var\\(--font-${name}\\)`).test(rules))
    .flatMap(([, selector]) => selector.replace(/\/\*[\s\S]*?\*\//g, '').split(','))
    .map((selector) => selector.replace(/::?(before|after|hover|focus|marker)[\w-]*/g, '').trim())
    .filter((selector) => selector && !selector.startsWith(':root') && !selector.startsWith('@'));
}

/** Which letters a page shows in which font */
function lettersOf(html, selectors) {
  const body = parse(html, { comment: false, blockTextElements: { script: false, style: false, pre: true } }).querySelector('body');
  for (const node of body.querySelectorAll('script, style')) node.remove();
  const found = {};
  for (const [family, list] of [[MONO, selectors.mono], [NOTE, selectors.note]]) {
    const nodes = list.flatMap((selector) => body.querySelectorAll(selector));
    found[family] = letters(nodes.map((node) => node.text).join(''));
    for (const node of nodes) node.remove();
  }
  found[SANS] = letters(body.text);
  return found;
}

export default function fonts() {
  let base = '/';
  return {
    name: 'fonts',
    hooks: {
      'astro:config:setup'({ command, injectScript }) {
        // While writing, whole fonts straight from the packages.
        if (command === 'dev') injectScript('page-ssr', `import '/src/build/fonts-dev.css';`);
      },
      'astro:config:done'({ config }) {
        base = config.base.replace(/\/$/, '');
      },
      async 'astro:build:done'({ dir, logger }) {
        const root = fileURLToPath(dir);
        const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith('.html'));
        const pages = await Promise.all(files.map(async (file) => ({ file, html: await readFile(root + file, 'utf8') })));
        const css = await readFile(new URL('../styles/global.css', import.meta.url), 'utf8');
        const selectors = { note: selectorsOf(css, 'note'), mono: [...selectorsOf(css, 'mono'), 'code', 'pre'] };

        // Scripts write words of their own, so their letters count for the pages that load them.
        const scripts = new Map();
        for (const file of (await readdir(`${root}_astro`)).filter((name) => name.endsWith('.js'))) {
          scripts.set(file, await readFile(`${root}_astro/${file}`, 'utf8'));
        }
        // A widget is asked for by name, so its letters only count where its picture is.
        const widgets = (await readdir(new URL('../widgets/', import.meta.url))).map((name) => name.replace(/\.ts$/, ''));
        const said = (html) => {
          const others = widgets.filter((name) => !html.includes(`data-widget="${name}"`));
          const seen = new Set();
          const visit = (text) => {
            for (const [name] of text.matchAll(/[\w.\-[\]]+\.js/g)) {
              if (!scripts.has(name) || seen.has(name) || others.includes(name.split('.')[0])) continue;
              seen.add(name);
              visit(scripts.get(name));
            }
          };
          visit(html);
          return [...seen].map((name) => scripts.get(name)).join('').replace(/[\x00-\x7f]/g, '') + ASCII;
        };
        for (const page of pages) {
          page.letters = lettersOf(page.html, selectors);
          for (const letter of letters(said(page.html))) page.letters[SANS].add(letter);
        }

        await mkdir(`${root}_astro/fonts`, { recursive: true });
        const made = new Map();
        let bytes = 0;
        async function cut({ family, weight, file, axes }, set, whole = false) {
          if (!set.size) return undefined;
          const key = `${file} ${inOrder(set).join('')}`;
          if (!made.has(key)) {
            made.set(key, (async () => {
              const data = await subsetFont(await readFile(require.resolve(file)), [...set].join(''), { targetFormat: 'woff2', variationAxes: axes });
              const name = `${family.split(' ')[0].toLowerCase()}-${hash(data)}.woff2`;
              await writeFile(`${root}_astro/fonts/${name}`, data);
              bytes += data.length;
              const url = `${base}/_astro/fonts/${name}`;
              return { url, face: `@font-face{font-family:'${family}';font-weight:${weight};font-display:fallback;src:url(${url}) format('woff2')${whole ? '' : `;unicode-range:${rangeOf(set)}`}}` };
            })());
          }
          return made.get(key);
        }

        const count = new Map();
        for (const page of pages) for (const letter of page.letters[SANS]) count.set(letter, (count.get(letter) ?? 0) + 1);
        const shared = new Set([...count].filter(([, times]) => times >= Math.min(SHARED, pages.length)).map(([letter]) => letter));
        const everywhere = (family) => new Set([...pages.flatMap((page) => [...page.letters[family]]), ...ASCII]);
        const [note, mono] = [everywhere(NOTE), everywhere(MONO)];
        // Plex Mono has no Hangul. Leave it to the reader's own font, as the styles say.
        for (const letter of mono) if (letter > '\u024f') mono.delete(letter);

        const arrows = Object.keys(ARROWS).filter((arrow) => note.delete(arrow));

        for (const page of pages) {
          // The browser looks here first, and in the shared file for every other letter.
          const own = new Set([...page.letters[SANS]].filter((letter) => !shared.has(letter)));
          const [sans, noteRegular, noteBold, monoRegular, monoBold] = SOURCES;
          const cuts = await Promise.all([cut(sans, shared, true), cut(sans, own), cut(noteRegular, note), cut(noteBold, new Set(' *0123456789')), cut(monoRegular, mono), cut(monoBold, mono), ...arrows.map((arrow) => {
            const file = `@fontsource/nanum-gothic-coding/files/nanum-gothic-coding-${ARROWS[arrow]}-400-normal.woff2`;
            return cut({ family: NOTE, weight: 400, file }, new Set(arrow));
          })]);
          const faces = cuts.filter(Boolean);
          // The first screen needs these. The others are asked for when their text comes up.
          const first = cuts.slice(0, 3).filter(Boolean);
          const head =
            first.map(({ url }) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${url}">`).join('') +
            `<style>${faces.map(({ face }) => face).join('')}</style>`;
          if (!page.html.includes('</title>')) throw new Error(`${page.file}: </title>이 없어 글꼴을 넣을 수 없습니다.`);
          await writeFile(root + page.file, page.html.replace('</title>', () => `</title>${head}`));
        }
        logger.info(`글꼴 ${made.size}개, 모두 ${Math.round(bytes / 1024)}KB`);
      },
    },
  };
}
