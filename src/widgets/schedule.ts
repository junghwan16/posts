// Which runs a schedule makes. The rules are checked against next_dagrun_info() of Airflow 2.11.2 and 3.4.1.
import { choicesFor, code, make, scrubFor, status } from '../scripts/controls';
import { clamp, eased, glide, swap, together, type Glide } from '../scripts/motion';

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


type Row = {
  node: HTMLButtonElement;
  span: HTMLElement;
  from: Glide;
  to: Glide;
  starts: Glide;
  /** Which line it stands on, counted from the top */
  place: Glide;
  look: Glide;
};
/** How tall a row is, in rem */
const ROW = 1.75;

export default function schedule(figure: HTMLElement) {
  const setting: Setting = { cron: '@daily', interval: true, catchup: false, on: 5 };
  const ways = ['Airflow 2의 문자열', 'Airflow 3의 문자열', 'CronDataIntervalTimetable'];
  let way = 2;
  /** The day a run's interval ends on. No two runs share one, so a run keeps its row when the settings change. */
  let picked = 0;
  /** What the reader pressed. It stays picked for as long as the settings leave it there. */
  let pressed = 0;

  const sample = make('pre', 'lab__code');
  const rows = make('div', 'lab__runs');
  const below = make('div', 'lab__below');
  const detail = make('dl', 'values');
  const note = make('p', 'bars__note');
  const spoken = status();
  const drawn = new Map<number, Row>();
  const percent = (at: number) => ((at - 1) / LAST) * 100;

  const values = ['실행 시작', 'data_interval_start', 'data_interval_end', '{{ ds }}'].map((name, index) => {
    const term = make('dt');
    term.append(index ? code(name) : name);
    const value = make('dd');
    detail.append(term, value);
    return value;
  });

  function rowOf(run: Run, index: number, first: boolean): Row {
    const node = make('button', 'lab__run');
    node.type = 'button';
    const line = make('span', 'runs__line');
    const span = make('span', 'runs__span');
    // As wide as the line, so a share of itself is a share of the line.
    const rail = make('span', 'lab__rail');
    rail.append(make('span', 'runs__start'));
    line.append(...Array.from({ length: LAST }, () => make('i')), span, rail);
    node.append(line);
    node.addEventListener('click', () => {
      pressed = run.to;
      draw();
    });
    let ready = false;
    const edges = together(() => {
      if (ready) span.style.clipPath = `inset(0 ${100 - percent(Math.max(to.get(), from.get()))}% 0 ${percent(from.get())}% round 1rem)`;
    });
    // A new run grows back from the end of its days.
    const from = glide(first ? run.from : run.to, edges);
    const to = glide(run.to, edges);
    const starts = glide(run.starts, (value) => (rail.style.transform = `translateX(${percent(value)}%)`));
    const place = glide(index, (value) => (node.style.transform = `translateY(${value * ROW}rem)`));
    const look = glide(first ? 1 : 0.35, (value) => (node.style.opacity = value < 1 ? `${clamp(value, 0, 1)}` : ''));
    ready = true;
    edges();
    return { node, span, from, to, starts, place, look };
  }

  // What comes under the rows. The page is laid out once, and this slides from where it was to where it is now.
  let count = 0;
  const under = glide(0, (value) => (below.style.transform = value ? `translateY(${value * ROW}rem)` : ''));

  function draw(speak = true, first = false) {
    const { cron, interval, catchup, on } = setting;
    const runs = runsOf(setting);
    picked = (runs.find(({ to }) => to === pressed) ?? runs[0])?.to ?? 0;

    const written = way === 2 ? ['    schedule=CronDataIntervalTimetable(', `        "${cron}", timezone=SEOUL`, '    ),'] : [`    schedule="${cron}",`];
    const text = ['with DAG(', '    start_date=pendulum.datetime(2026, 1, 1, tz=SEOUL),', ...written, `    catchup=${catchup ? 'True' : 'False'},`, ')'];
    const old = Array.from(sample.children, (line) => line.textContent);
    if (old.join('\n') !== text.join('\n')) {
      sample.replaceChildren(
        ...text.map((line) => {
          const part = make('code', '', line);
          if (!first && !old.includes(line)) part.className = 'is-new';
          return part;
        })
      );
    }

    const keep = new Set(runs.map(({ to }) => to));
    for (const [to, row] of drawn) {
      if (keep.has(to)) continue;
      drawn.delete(to);
      row.node.disabled = true;
      row.look.to(0, eased(0.14), { done: () => row.node.remove() });
    }
    runs.forEach((run, index) => {
      let row = drawn.get(run.to);
      if (!row) {
        row = rowOf(run, index, first);
        drawn.set(run.to, row);
      }
      // Stay in order among the rows that are on their way out.
      const after = runs.slice(index + 1).map(({ to }) => drawn.get(to)?.node).find((node) => node?.isConnected);
      if (!row.node.isConnected) rows.insertBefore(row.node, after ?? null);
      row.place.to(index);
      row.look.to(1);
      row.from.to(run.from);
      row.to.to(run.to);
      row.starts.to(run.starts);
      row.span.style.opacity = interval ? '1' : '0';
      row.node.setAttribute('aria-pressed', String(run.to === picked));
      row.node.setAttribute('aria-label', `${index + 1}번째 실행, ${when(run.starts)} 시작`);
    });

    if (runs.length !== count) {
      rows.style.height = `${runs.length * ROW}rem`;
      if (!first) {
        under.jump(under.get() + count - runs.length);
        under.to(0);
      }
      count = runs.length;
    }

    const run = runs.find(({ to }) => to === picked);
    const texts = run ? [when(run.starts), when(run.from), when(run.to), ds(run.from)] : ['', '', '', ''];
    values.forEach((value, index) => (first ? (value.textContent = texts[index]) : swap(value, texts[index])));
    const days = run ? run.to - run.from : 0;
    const late = run && run.starts > run.to ? ' 밀린 실행이라 DAG을 켜자마자 시작한다.' : '';
    const words = !run
      ? '이 그림의 날짜 안에서는 실행이 없다.'
      : days === 0
        ? `시작과 끝이 같아서, 이 구간으로 이벤트를 세면 0건이다.${late}`
        : days === 1
          ? `${date(run.from)} 하루를 센다.${late}`
          : `${date(run.from)}부터 ${date(run.to - 1)}까지 ${days}일을 한꺼번에 센다.${late}`;
    if (first) note.textContent = words;
    else swap(note, words);
    if (speak) spoken.textContent = `실행 ${runs.length}개. ${words}`;
  }

  const cronChoices = choicesFor('주기', CRONS.map(({ name }) => name), (index) => {
    setting.cron = CRONS[index].cron;
    draw();
  });
  const wayChoices = choicesFor('적는 방법', ways, (index) => {
    way = index;
    setting.interval = index !== 1;
    draw();
  }, way);
  const catchChoices = choicesFor('catchup', ['True', 'False'], (index) => {
    setting.catchup = index === 0;
    draw();
  }, 1);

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
  const controls = make('div', 'controls');
  for (const { title, group } of [wayChoices, cronChoices, catchChoices]) controls.append(title, group);
  const picture = make('div', 'lab__picture');
  picture.append(days, rows);
  const chosen = make('div', 'lab__detail');
  chosen.append(detail, note);
  const result = make('div', 'lab__result');
  below.append(key, chosen);
  result.append(picture, below);
  figure.append(controls, sample, result, spoken);
  draw(false, true);
  // The line stands at ten in the morning, so the track of the handle starts ten hours in.
  const track = make('span', 'lab__track');
  picture.append(track);
  scrubFor({
    name: 'DAG을 켠 때',
    max: LAST - 1,
    step: 1,
    value: setting.on - 1,
    frame: picture,
    track,
    anywhere: false,
    move: (at) => `켠 때 ${when(Math.round(at) + 1 + 10 / 24)}`,
    settle(value, begin) {
      setting.on = value + 1;
      if (!begin) draw();
      return when(setting.on + 10 / 24);
    },
  });
}
