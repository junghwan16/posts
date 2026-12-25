// The report of the Airflow post, to break and to mend by running Saturday's run again.
import { button, choicesFor, make, status } from '../scripts/controls';

const DAYS = [
  { name: '토요일', seen: 1200 },
  { name: '일요일', seen: 900 },
  { name: '월요일', seen: 1050 },
];
const MOST = 3600;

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

export default function reportWidget(figure: HTMLElement) {
  let today = 2;
  let byInterval = false;
  let replaces = false;
  let report = fresh(today);
  const said = make('p', 'bars__note');
  const spoken = status();
  const table = make('div', 'bars report');
  table.style.setProperty('--columns', '3.2em minmax(0,1fr) 9.5em');
  const lines = DAYS.map(({ name, seen }) => {
    const label = make('p', 'bars__label', name);
    const line = make('p', 'bars__line');
    const bar = make('span', 'bars__bar');
    bar.append(make('i'));
    const mark = make('span', 'cut');
    mark.style.left = `${(seen / MOST) * 100}%`;
    line.append(bar, mark);
    const value = make('p', 'bars__value');
    table.append(label, line, value);
    return { label, line, bar, value };
  });

  function draw(text: string, speak = true) {
    lines.forEach(({ label, line, bar, value }, day) => {
      const { seen } = DAYS[day];
      const rows = report[day];
      const total = sum(rows);
      const known = day < today;
      const right = total === seen;
      bar.style.width = `${Math.min(total / MOST, 1) * 100}%`;
      line.classList.toggle('is-wrong', known && !right);
      value.classList.toggle('value--lost', known && !right);
      value.textContent = !known ? '아직' : !rows.length ? '없음' : right ? `${total.toLocaleString('ko')}, 맞음` : `${total.toLocaleString('ko')}, ${rows.length}배`;
      for (const part of [label, line, value]) part.classList.toggle('is-later', !known);
    });
    const good = report.every((rows, day) => day >= today || sum(rows) === DAYS[day].seen);
    said.textContent = good ? `${text} 이제 리포트가 실제와 같다.` : text;
    if (speak) spoken.textContent = said.textContent;
  }

  const begin = (speak = true) => {
    report = fresh(today);
    draw('토요일 실행이 실패해서 토요일이 비어 있다.', speak);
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
  const act = button('visual__act', '토요일 실행 다시 돌리기');
  act.addEventListener('click', () => {
    const had = (day: number) => report[day].length > 0;
    const next = rerun(report, today, byInterval, replaces);
    const text = `${DAYS[next.day].name}을 세어 ${!had(next.day) ? '저장했다.' : replaces ? '새 값으로 바꿨다.' : '한 번 더 저장했다.'}`;
    report = next.report;
    draw(report[0].length ? text : `${text} 토요일은 아직 비어 있다.`);
  });
  const reset = button('visual__act', '처음으로');
  reset.addEventListener('click', () => begin());
  const acts = make('div', 'visual__acts');
  acts.append(act, reset);
  const controls = make('div', 'lab__controls');
  for (const { title, group } of [days, ranges, saves]) {
    const part = make('div');
    part.append(title, group);
    controls.append(part);
  }
  const key = make('p', 'runs__key');
  key.setAttribute('aria-hidden', 'true');
  for (const [look, name] of [['report__key', '리포트의 노출'], ['report__real', '실제 노출']]) {
    const item = make('span');
    item.append(make('i', look), ` ${name}`);
    key.append(item);
  }
  figure.append(controls, acts, table, key, said, spoken);
  begin(false);
}
