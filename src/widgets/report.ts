// The report of the Airflow post, to break and to mend by running Saturday's run again.
import { button, choicesFor, make, onResize, status } from '../scripts/controls';
import { COUNT, THROW, eased, glide, play, still, swap, together, type Glide } from '../scripts/motion';

const DAYS = [
  { name: '토요일', seen: 1200 },
  { name: '일요일', seen: 900 },
  { name: '월요일', seen: 1050 },
];
/** The bars shrink together once a day holds more than this. */
const MOST = 2700;

export type Report = number[][];
/** Saturday failed. Every midnight after that went well. `today` is 1 for Sunday. */
export const fresh = (today: number): Report => DAYS.map(({ seen }, day) => (day > 0 && day < today ? [seen] : []));
export function rerun(report: Report, today: number, byInterval: boolean, replaces: boolean) {
  const day = byInterval ? 0 : today - 1;
  const next = report.map((rows) => [...rows]);
  next[day] = [...(replaces ? [] : next[day]), DAYS[day].seen];
  return { report: next, day };
}
const sum = (rows: number[]) => rows.reduce((total, row) => total + row, 0);


type Block = { node: HTMLElement; size: number; left: Glide; drawn: number };

export default function reportWidget(figure: HTMLElement) {
  let today = 2;
  let byInterval = false;
  let replaces = false;
  let report = fresh(today);
  const said = make('p', 'bars__note');
  const spoken = status();
  const table = make('div', 'bars report');
  table.style.setProperty('--columns', '3.2em minmax(0,1fr) 6.4em');
  // Stands behind the day that the next press will count.
  const aim = make('span', 'report__aim');
  table.append(aim);
  let tall = 0;
  const [top, height] = [
    glide(0, (value) => (aim.style.transform = `translateY(${value}px)`)),
    glide(0, (value) => Math.abs(value - tall) > 0.1 && (aim.style.height = `${Math.max((tall = value), 0)}px`)),
  ];
  const lines = DAYS.map(({ name }) => {
    const label = make('p', 'bars__label', name);
    const line = make('p', 'bars__line');
    const mark = make('span', 'report__real');
    line.append(mark);
    const value = make('p', 'bars__value');
    const total = make('span', 'report__total');
    const word = make('span', 'report__word');
    value.append(total, word);
    table.append(label, line, value);
    const number = glide(0, (now) => (total.textContent = Math.round(now).toLocaleString('ko')), COUNT);
    return { label, line, mark, value, total, word, number, blocks: [] as Block[] };
  });
  // Everything is drawn against one length, so the three days can be compared.
  let most = MOST;
  /** How wide a line is, in pixels */
  let across = 0;
  const place = together(() => {
    lines.forEach(({ mark, blocks }, day) => {
      mark.style.transform = `translateX(${(DAYS[day].seen / most) * across}px)`;
      for (const block of blocks) {
        block.node.style.transform = `translateX(${(block.left.get() / most) * across}px)`;
        const width = (block.size / most) * across;
        // Only when the scale changes. A block that flies in keeps its size.
        if (Math.abs(width - block.drawn) > 0.1) block.node.style.width = `${(block.drawn = width)}px`;
      }
    });
  });
  const scale = glide(MOST, (value) => {
    most = value;
    place();
  });

  function blockOf(day: number, from: number, size: number, arrives: boolean): Block {
    const node = make('span', 'report__block', size.toLocaleString('ko'));
    lines[day].line.append(node);
    const block: Block = { node, size, left: glide(from, place), drawn: 0 };
    // It flies in from the right and lands against the ones before it.
    if (arrives && !still.matches) {
      block.left.jump(from + most * 0.4);
      block.left.to(from, THROW);
      play(node, { opacity: [0.35, 1] }, eased(0.12));
    }
    return block;
  }
  function drop({ node }: Block) {
    // Gone before the next one lands.
    play(node, { opacity: [1, 0] }, eased(0.14), { done: () => node.remove() });
  }

  const target = () => (byInterval ? 0 : today - 1);
  /** Where each day stands in the table */
  let spots: number[][] = [];
  function point(now = false) {
    const goals = spots[target()];
    if (goals) [top, height].forEach((side, index) => (now ? side.jump(goals[index]) : side.to(goals[index])));
  }

  function draw(text: string, speak = true) {
    lines.forEach(({ label, line, value, word, number, total: digits, blocks }, day) => {
      const { seen } = DAYS[day];
      const rows = report[day];
      const total = sum(rows);
      const known = day < today;
      const right = total === seen;
      line.classList.toggle('is-wrong', known && !right);
      value.classList.toggle('value--lost', known && !right);
      digits.hidden = !rows.length;
      if (speak) number.to(total);
      else number.jump(total);
      swap(word, !known ? '아직' : !rows.length ? '없음' : right ? '맞음' : `${rows.length}배`);
      for (const part of [label, line, value]) part.classList.toggle('is-later', !known);
      for (const { node } of blocks) node.classList.toggle('is-first', node === blocks[0]?.node);
    });
    scale.to(Math.max(MOST, ...report.map(sum)));
    place();
    const good = report.every((rows, day) => day >= today || sum(rows) === DAYS[day].seen);
    swap(said, good ? `${text} 이제 리포트가 실제와 같다.` : text);
    if (speak) spoken.textContent = said.textContent;
  }

  const begin = (speak = true) => {
    report = fresh(today);
    lines.forEach((line, day) => {
      const kept = line.blocks.slice(0, report[day].length);
      line.blocks.slice(kept.length).forEach(drop);
      line.blocks = [...kept, ...report[day].slice(kept.length).map((size) => blockOf(day, 0, size, speak))];
    });
    draw(`토요일 실행이 실패해서 토요일이 비어 있다. 지금 다시 돌리면 ${DAYS[target()].name}을 센다.`, speak);
    point(!speak);
  };
  const days = choicesFor('다시 돌리는 때', ['일요일', '월요일', '화요일'], (index) => {
    today = index + 1;
    begin();
  }, today - 1);
  const ranges = choicesFor('셀 구간', ['오늘을 기준으로 어제', '맡은 간격'], (index) => {
    byInterval = index === 1;
    begin();
  });
  const saves = choicesFor('저장하는 방법', ['INSERT만', 'DELETE와 INSERT'], (index) => {
    replaces = index === 1;
    begin();
  });
  const act = button('visual__act visual__act--main', '토요일 실행 다시 돌리기');
  act.addEventListener('click', () => {
    const { report: next, day } = rerun(report, today, byInterval, replaces);
    const line = lines[day];
    const had = report[day].length > 0;
    if (replaces) line.blocks.splice(0).forEach(drop);
    line.blocks.push(blockOf(day, sum(next[day]) - DAYS[day].seen, DAYS[day].seen, true));
    report = next;
    const text = `${DAYS[day].name}을 세어 ${!had ? '저장했다.' : replaces ? '새 값으로 바꿨다.' : '한 번 더 저장했다.'}`;
    draw(report[0].length ? text : `${text} 토요일은 아직 비어 있다.`);
  });
  const reset = button('visual__act', '처음으로');
  reset.addEventListener('click', () => begin());
  const acts = make('div', 'visual__acts');
  acts.append(act, reset);
  const controls = make('div', 'controls');
  for (const { title, group } of [days, ranges, saves]) controls.append(title, group);
  const key = make('p', 'runs__key');
  key.setAttribute('aria-hidden', 'true');
  for (const [look, name] of [['report__key', '실행 한 번이 저장한 노출'], ['report__line', '실제 노출']]) {
    const item = make('span');
    item.append(make('i', look), ` ${name}`);
    key.append(item);
  }
  figure.append(controls, acts, table, key, said, spoken);
  begin(false);
  onResize([table], () => {
    spots = lines.map(({ label, line }) => [Math.min(label.offsetTop, line.offsetTop) - 6, Math.max(label.offsetHeight, line.offsetHeight) + 12]);
    across = lines[0].line.offsetWidth;
    place();
    point(true);
  });
}
