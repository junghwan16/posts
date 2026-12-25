// Which runs a schedule makes. The rules are checked against next_dagrun_info() of Airflow 2.11.2 and 3.4.1.
import { choicesFor, code, make, sliderFor, status } from '../scripts/controls';

export type Run = { from: number; to: number; starts: number };
export type Setting = { cron: string; interval: boolean; catchup: boolean; on: number };

const LAST = 12; // The picture ends with January 12.
const WEEK = '일월화수목금토';
/** January 1, 2026 is a Thursday. */
export const weekday = (day: number) => (day + 3) % 7;

const CRONS = [
  { cron: '@daily', name: '매일', fits: () => true },
  { cron: '0 0 * * 1-5', name: '평일', fits: (day: number) => weekday(day) >= 1 && weekday(day) <= 5 },
  { cron: '0 0 * * 1', name: '월요일마다', fits: (day: number) => weekday(day) === 1 },
];

/** Turned on at 10 in the morning of a day. Days are numbers, and a start in between is that hour. */
export function runsOf({ cron, interval, catchup, on }: Setting): Run[] {
  const { fits } = CRONS.find((one) => one.cron === cron)!;
  const ticks = Array.from({ length: LAST }, (_, index) => index + 1).filter(fits);
  const runs = interval ? ticks.slice(1).map((to, index) => ({ from: ticks[index], to })) : ticks.map((to) => ({ from: to, to }));
  const now = on + 10 / 24;
  const past = runs.filter(({ to }) => to <= now);
  const kept = catchup ? past : past.slice(-1);
  return [...kept, ...runs.filter(({ to }) => to > now)].map((run) => ({ ...run, starts: Math.max(now, run.to) }));
}

const date = (day: number) => `1월 ${day}일(${WEEK[weekday(day)]})`;
const when = (at: number) => `${date(Math.floor(at))} ${at % 1 ? '10' : '0'}시`;
/** {{ ds }} is written in UTC, where midnight in Seoul is still the day before. */
export const ds = (day: number) => (day === 1 ? '2025-12-31' : `2026-01-${String(day - 1).padStart(2, '0')}`);

export default function schedule(figure: HTMLElement) {
  const setting: Setting = { cron: '@daily', interval: true, catchup: false, on: 5 };
  const ways = ['Airflow 2에서 문자열', 'Airflow 3에서 문자열', 'CronDataIntervalTimetable'];
  let way = 2;
  let picked = 0;

  const sample = make('pre', 'lab__code');
  const rows = make('div', 'lab__runs');
  const detail = make('dl', 'values');
  const note = make('p', 'bars__note');
  const spoken = status();

  const percent = (at: number) => `${((at - 1) / LAST) * 100}%`;

  function draw(speak = true) {
    const { cron, interval, catchup, on } = setting;
    const runs = runsOf(setting);
    picked = Math.min(picked, Math.max(runs.length - 1, 0));

    const written = way === 2 ? `CronDataIntervalTimetable(\n        "${cron}", timezone=SEOUL\n    )` : `"${cron}"`;
    sample.replaceChildren(code(`with DAG(\n    start_date=pendulum.datetime(2026, 1, 1, tz=SEOUL),\n    schedule=${written},\n    catchup=${catchup ? 'True' : 'False'},\n)`));

    rows.replaceChildren(
      ...runs.map((run, index) => {
        const row = make('button', 'lab__run');
        row.type = 'button';
        row.setAttribute('aria-pressed', String(index === picked));
        const line = make('span', 'runs__line');
        line.append(...Array.from({ length: LAST }, () => make('i')));
        if (interval) {
          const span = make('span', 'runs__span');
          span.style.left = percent(run.from);
          span.style.width = `${((run.to - run.from) / LAST) * 100}%`;
          line.append(span);
        }
        const dot = make('span', 'runs__start');
        dot.style.left = percent(run.starts);
        line.append(dot);
        row.setAttribute('aria-label', `${index + 1}번째 실행, ${when(run.starts)} 시작`);
        row.append(line);
        row.addEventListener('click', () => {
          picked = index;
          draw();
          rows.querySelectorAll('button')[index]?.focus();
        });
        return row;
      })
    );

    const run = runs[picked];
    const values: [string, string][] = run
      ? [
          ['실행 시작', when(run.starts)],
          ['data_interval_start', when(run.from)],
          ['data_interval_end', when(run.to)],
          ['{{ ds }}', ds(run.from)],
        ]
      : [];
    detail.replaceChildren(
      ...values.flatMap(([name, value]) => {
        const term = make('dt');
        term.append(name === '실행 시작' ? name : code(name));
        return [term, make('dd', '', value)];
      })
    );
    const days = run ? run.to - run.from : 0;
    const late = run && run.starts > run.to ? ' 밀린 실행이라 DAG을 켜자마자 시작한다.' : '';
    note.textContent = !run
      ? '이 그림의 날짜 안에서는 실행이 없다.'
      : days === 0
        ? `시작과 끝이 같아서, 이 구간으로 이벤트를 세면 0건이다.${late}`
        : days === 1
          ? `${date(run.from)} 하루를 센다.${late}`
          : `${date(run.from)}부터 ${date(run.to - 1)}까지 ${days}일을 한꺼번에 센다.${late}`;
    if (speak) spoken.textContent = `실행 ${runs.length}개. ${note.textContent}`;
    range.setAttribute('aria-valuetext', when(on + 10 / 24));
    time.textContent = when(on + 10 / 24);
  }

  const cronChoices = choicesFor('주기', CRONS.map(({ name }) => name), (index) => {
    setting.cron = CRONS[index].cron;
    draw();
  });
  const wayChoices = choicesFor('스케줄을 적는 방법', ways, (index) => {
    way = index;
    setting.interval = index !== 1;
    draw();
  }, way);
  const catchChoices = choicesFor('catchup', ['True', 'False'], (index) => {
    setting.catchup = index === 0;
    draw();
  }, 1);
  const { slider, time, range } = sliderFor('DAG을 켠 때', LAST - 1, 1, setting.on - 1);
  range.addEventListener('input', () => {
    setting.on = Number(range.value) + 1;
    draw();
  });

  const days = make('p', 'runs__days');
  days.setAttribute('aria-hidden', 'true');
  days.append(...Array.from({ length: LAST }, (_, index) => make('span', '', `${index + 1}`)));
  const key = make('p', 'runs__key');
  key.setAttribute('aria-hidden', 'true');
  for (const [look, name] of [['runs__span', '맡은 간격'], ['runs__start', '실행 시작']]) {
    const item = make('span');
    item.append(make('i', look), ` ${name}`);
    key.append(item);
  }
  const controls = make('div', 'lab__controls');
  for (const { title, group } of [wayChoices, cronChoices, catchChoices]) {
    const part = make('div');
    part.append(title, group);
    controls.append(part);
  }
  const chosen = make('div', 'lab__detail');
  chosen.append(detail, note);
  const result = make('div', 'lab__result');
  result.append(days, rows, key, chosen);
  figure.append(controls, slider, sample, result, spoken);
  draw(false);
}
