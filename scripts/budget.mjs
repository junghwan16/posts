// What a first visit to each page downloads, against the budget in AGENTS.md. Run it after pnpm build.
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const LIMITS = { html: 25, js: 6, jsWithVisuals: 22, widgets: 30, fonts: 140 };
const dist = new URL('../dist/', import.meta.url);
const read = (path) => readFileSync(new URL(path, dist));
const kilobytes = (bytes) => bytes / 1024;
const packed = (data) => kilobytes(gzipSync(data, { level: 9 }).length);

/** src/widgets/이름.ts, and ```try. Asked for by name, after the page is there. */
const WIDGETS = readdirSync(new URL('../src/widgets/', import.meta.url)).map((name) => name.replace(/\.ts$/, ''));
WIDGETS.push('try');
const widgetOf = (name) => WIDGETS.find((widget) => name.startsWith(`${widget}.`));

/** A script and everything it may still ask for, but for the widgets */
function follow(name, seen = new Set()) {
  if (seen.has(name) || (seen.size && widgetOf(name))) return seen;
  seen.add(name);
  for (const [, next] of read(`_astro/${name}`).toString().matchAll(/["']\.\/([\w.\-[\]]+\.js)["']/g)) follow(next, seen);
  return seen;
}

const problems = [];
const rows = {};
for (const file of readdirSync(dist, { recursive: true }).filter((name) => name.endsWith('.html')).sort()) {
  const html = read(file).toString();
  const page = file.replace(/\/?index\.html$/, '') || '글 목록';
  const check = (what, value, limit) => value > limit && problems.push(`${page}: ${what} ${value.toFixed(1)}, 기준은 ${limit}`);
  const head = html.slice(0, html.indexOf('</head>'));

  const outside = [...head.matchAll(/<link[^>]+(?:stylesheet|preconnect|preload)[^>]+href="(https?:[^"]+)"/g)].map(([, url]) => url);
  check('바깥 서버', outside.length, 0);
  const blocking = [...head.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)].filter(([, url]) => !url.includes('katex'));
  check('첫 화면을 막는 파일', blocking.length, 0);

  const scripts = new Set();
  for (const [, name] of html.matchAll(/<script[^>]+src="[^"]*\/_astro\/([^"]+)"/g)) follow(name, scripts);
  const withVisuals = html.includes('data-visual=');
  const sizeOf = (names) => [...names].reduce((sum, name) => sum + packed(read(`_astro/${name}`)), 0);
  const js = sizeOf(scripts);
  check('자바스크립트(KB)', js, withVisuals ? LIMITS.jsWithVisuals : LIMITS.js);

  const extra = new Set();
  for (const name of readdirSync(new URL('_astro/', dist))) if (new RegExp(`data-(widget|visual)="${widgetOf(name)}"`).test(html)) follow(name).forEach((one) => scripts.has(one) || extra.add(one));
  const widgets = sizeOf(extra);
  check('위젯(KB)', widgets, LIMITS.widgets);

  const fonts = [...new Set([...html.matchAll(/url\([^)]*\/_astro\/(fonts\/[^)]+)\)/g)].map(([, name]) => name))];
  const fontSize = fonts.reduce((sum, name) => sum + kilobytes(read(`_astro/${name}`).length), 0);
  check('글꼴(KB)', fontSize, LIMITS.fonts);
  check('HTML(KB)', packed(html), LIMITS.html);
  rows[page] = { 'HTML+CSS': +packed(html).toFixed(1), JS: +js.toFixed(1), 위젯: +widgets.toFixed(1), 글꼴: +fontSize.toFixed(1), 합계: +(packed(html) + js + widgets + fontSize).toFixed(1), 파일: 1 + scripts.size + extra.size + fonts.length };
}

console.table(rows);
if (problems.length) {
  console.error(`\n기준을 넘은 곳:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('모두 기준 안이다. (압축한 KB, 그림 파일 빼고)');
