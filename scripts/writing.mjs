// Whether every post went through '글 점검' in AGENTS.md. pnpm build runs it first, so an unchecked post is not deployed.
//   pnpm writing                     every post
//   pnpm writing 글이름              the lines worth a second look in one post
//   pnpm writing 글이름 --done ...   record the eight results
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const posts = new URL('../src/content/posts/', import.meta.url);
const record = new URL('./writing-checked.json', import.meta.url);
const ITEMS = 8;
/** A typo may be fixed without a new check */
const SMALL = 2;

const checked = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : {};
const textOf = (name) => readFileSync(new URL(`${name}.md`, posts), 'utf8');
const names = readdirSync(posts).filter((file) => file.endsWith('.md')).map((file) => file.slice(0, -3)).sort();
const blocksOf = (text) => text.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
const marksOf = (name) => blocksOf(textOf(name)).map((block) => createHash('sha256').update(block).digest('hex').slice(0, 8));

/** Blocks that were added, rewritten or removed since the last check */
function changed(name) {
  if (!checked[name]) return Infinity;
  const [now, then] = [new Set(marksOf(name)), new Set(checked[name].blocks)];
  return Math.max([...now].filter((mark) => !then.has(mark)).length, [...then].filter((mark) => !now.has(mark)).length);
}

const LOOK = [
  ['5', /^(?![|#<>`\-\d]).*$/, (line) => line.split(/(?<=[.?!])\s+/).length > 4, '네 문장이 넘는 문단'],
  ['7', /아니라|아니다\. /, null, "'A가 아니라 B'"],
  ['7', /(중요한|필요한|조심할|정작 [가-힣 ]+) (것은|건) /, null, "'중요한 것은'처럼 돌려 말하기"],
  ['7', /(는|은|ㄴ|라는|다는) 것이다/, null, "'~라는 것이다'"],
  ['8', /이 글(은|에서는)/, null, '글 소개'],
];

function look(name) {
  let code = false;
  textOf(name).split('\n').forEach((line, index) => {
    if (line.startsWith('```')) code = !code;
    if (code || line.startsWith('```')) return;
    for (const [item, pattern, also, what] of LOOK) {
      const found = line.match(pattern);
      if (found && (!also || also(line))) console.log(`${index + 1}줄  ${item}번 ${what}: ${line.slice(Math.max(0, found.index - 24), found.index + 40).trim()}`);
    }
  });
  console.log('\n기계가 찾을 수 있는 것만 적었다. 걸린 줄이 모두 틀린 것은 아니고, 1~4번과 6번은 읽어야 안다.');
}

const [name, flag, ...results] = process.argv.slice(2);
if (name && !names.includes(name)) {
  console.error(`'${name}'이라는 글이 없다. 있는 글: ${names.join(', ')}`);
  process.exit(1);
}
if (flag === '--done') {
  if (results.length !== ITEMS || results.some((result) => !['통과', '고침'].includes(result))) {
    console.error(`결과 ${ITEMS}개를 '통과'나 '고침'으로 차례대로 적는다. 실패가 남아 있으면 먼저 고친다.`);
    process.exit(1);
  }
  checked[name] = { results: results.join(' '), blocks: marksOf(name) };
  for (const old of Object.keys(checked)) if (!names.includes(old)) delete checked[old];
  writeFileSync(record, `${JSON.stringify(checked, null, 1).replace(/\n {3}"/g, ' "').replace(/\n {2}\]/g, ' ]')}\n`);
  console.log(`${name}: 점검한 것으로 적었다.`);
} else if (name) {
  look(name);
} else {
  const missing = names.filter((one) => changed(one) > SMALL);
  if (missing.length) {
    console.error(`점검하지 않은 글: ${missing.join(', ')}\nAGENTS.md의 '글 점검'을 차례대로 하고, pnpm writing 글이름 --done 으로 결과를 적는다.`);
    process.exit(1);
  }
  const before = names.filter((one) => checked[one].results === '점검 전').length;
  console.log(`새로 쓰거나 고친 글은 모두 점검했다.${before ? ` 점검표가 생기기 전의 글 ${before}편은 아직 보지 않았다.` : ''}`);
}
