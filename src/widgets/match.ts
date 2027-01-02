// Which runs a sensor looks at. The rules are checked against Airflow 3.4.1.
import { choicesFor, code as mono } from '../scripts/controls';
import { clamp } from '../scripts/motion';
import { acts, codeBlock, controls, rect, stage } from '../scripts/stage';

const DAY = 24;
const DAYS = 5;
const REPORTS = [2, 3, 4];

export type Setting = { hourly: boolean; interval: boolean; hour: number; many: boolean; delta: number; first: number };
export type Seen = { target: number; exists: boolean; from: number; to: number };

/** Hours count from January 1, 00:00. The report of a day runs when its interval is over, so its logical date is on that day. */
export function look({ hourly, interval, hour, many, delta, first }: Setting, day: number) {
  const mine = (day - 1) * DAY + hour;
  const midnight = (day - 1) * DAY;
  const targets = many ? Array.from({ length: 24 }, (_, index) => midnight + index + first) : [mine - delta];
  const long = hourly ? 1 : DAY;
  const seen: Seen[] = targets.map((target) => ({ target, exists: target % long === 0, from: interval ? target : target - long, to: interval ? target + long : target }));
  const found = seen.filter(({ exists }) => exists);
  const waits = found.length < seen.length;
  const right = found.filter(({ from, to }) => from >= midnight && to <= midnight + DAY);
  const hours = right.reduce((total, { from, to }) => total + to - from, 0);
  return { mine, midnight, seen, found, waits, right: !waits && hours === DAY && right.length === found.length, hours };
}

const when = (at: number) => `1월 ${Math.floor(at / DAY) + 1}일 ${((at % DAY) + DAY) % DAY}시`;

export default function match(figure: HTMLElement) {
  const now: Setting = { hourly: false, interval: true, hour: 6, many: false, delta: 0, first: 0 };
  const code = codeBlock();

  const scene = stage(figure, {
    lead: '적재 실행과 보고서 실행이 날마다 하나씩 생긴다. 파란 손잡이를 끌면 execution_delta가 바뀐다.',
    height: () => 268,
    draw(wide) {
      const { put, v, grab, say } = scene;
      const x = (at: number) => 8 + (at / (DAYS * DAY)) * (wide - 16);
      const [top, low] = [62, 206];
      const focus = look(now, 3);

      for (let day = 1; day <= DAYS; day++) {
        put(`d${day}`, 'text', { class: 'axis mid', x: x((day - 0.5) * DAY), y: 12 }, { text: day === 1 ? '1월 1일' : `${day}일`, layer: 0 });
        put(`r${day}`, 'path', { class: 'rule', d: `M${x((day - 1) * DAY)} 20V${low + 26}` }, { layer: 0 });
      }
      put('band', 'rect', { class: 'w-good', ...rect(x(2 * DAY), 20, x(3 * DAY) - x(2 * DAY), low + 6, 4) }, { layer: 0 });
      put('pn', 'text', { class: 'bold', x: 0, y: 40 }, { text: 'load_rides' });
      put('rn', 'text', { class: 'bold', x: 0, y: low + 46 }, { text: 'daily_report' });
      put('bn', 'text', { class: 'small good mid', x: x(2.5 * DAY), y: low + 46 }, { text: '3일 치' });

      // Loads: a pill over the hours that it loads, and a ring where its logical date is.
      const shift = v('shift', now.interval ? 0 : 1);
      const isSeen = new Map(focus.found.map((one) => [one.target, one]));
      if (now.hourly) {
        for (let hour = 0; hour < DAYS * DAY; hour++) {
          const key = now.interval ? hour : hour + 1;
          const one = isSeen.get(key);
          const good = one && hour >= 2 * DAY && hour < 3 * DAY;
          put(`h${hour}`, 'rect', { class: one ? (good ? 'f-good' : 'f-bad') : 'pale', ...rect(x(hour) + 0.5, top - 10, (wide - 16) / 120 - 1, 20, 1) });
        }
      } else {
        for (let day = 1; day <= DAYS; day++) {
          const logical = (day - 1 + shift) * DAY;
          const one = isSeen.get((day - 1 + (now.interval ? 0 : 1)) * DAY);
          const tone = one ? (day === 3 ? 'good' : 'bad') : '';
          put(`p${day}`, 'rect', { class: tone ? `w-${tone}` : 'tray', ...rect(x((day - 1) * DAY) + 2, top - 13, x(DAY) - x(0) - 4, 26, 13) });
          put(`p${day}t`, 'text', { class: `mid small${tone ? ` ${tone} bold` : ' dim'}`, x: x((day - 0.5) * DAY), y: top + 4.5 }, { text: `${day}일 치` });
          put(`p${day}l`, 'circle', { class: `ring${tone ? ` ${tone}` : ''}`, cx: x(logical), cy: top, r: 5.5 }, { layer: 2 });
        }
      }

      for (const day of REPORTS) {
        const one = look(now, day);
        const main = day === 3;
        const from = x(v(`c${day}:m`, one.mine));
        put(`c${day}`, 'rect', { class: main ? 'paper' : 'tray', ...rect(x((day - 1) * DAY) + 2, low - 13, x(DAY) - x(0) - 4, 26, 13) });
        put(`c${day}t`, 'text', { class: `mid small${main ? ' bold' : ' dim'}`, x: x((day - 0.5) * DAY) + 8, y: low + 4.5 }, { text: wide < 420 ? `${day}일` : `${day}일 보고서` });
        one.seen.forEach(({ target, exists }, index) => {
          // Strands stay strands: the one of a single sensor becomes the first of the twenty-four.
          const to = x(v(`c${day}:${index}`, target));
          const good = exists && look({ ...now }, day).right;
          const tone = !exists ? ' bad' : good ? ' good' : ' look';
          put(`c${day}-${index}`, 'path', { class: `line${tone}${now.many ? ' thin' : ''}`, d: `M${from} ${low - 6}C${from} ${low - 66} ${to} ${top + 76} ${to} ${top + 16}`, opacity: main ? 1 : 0.3 }, { layer: 1 });
          if (!exists && main) put(`c${day}-${index}x`, 'path', { class: 'line', style: 'stroke:var(--red)', d: `M${to - 4} ${top + 8}l8 8m0 -8l-8 8` }, { layer: 2 });
        });
        put(`c${day}l`, 'circle', { class: `ring${main ? ' look' : ''}`, cx: from, cy: low, r: 5.5, opacity: main ? 1 : 0.45 }, { layer: 2 });
      }

      if (!now.many) {
        const to = x(v('c3:0', focus.mine - now.delta));
        put('knob', 'circle', { class: 'f-look', cx: to, cy: top + 28, r: 9 }, { layer: 2 });
        put('knobw', 'text', { class: `small bold look${to > wide - 130 ? ' end' : ''}`, x: to > wide - 130 ? to - 16 : to + 16, y: top + 33 }, { text: when(focus.mine - now.delta), layer: 2 });
        grab('pull', rect(to - 22, top + 6, 44, 44), '센서가 찾는 logical_date', when(focus.mine - now.delta), (at) => aim(((at - 8) / (wide - 16)) * DAYS * DAY, true), (by) => aim(focus.mine - now.delta + by, false));
      }

      const { waits, found, right } = focus;
      const day = found[0] ? Math.floor(found[0].from / DAY) + 1 : 0;
      const which = day ? `${day}일` : '12월 31일';
      if (waits) say('bad', found.length ? `24개 가운데 ${found.length}개만 있다.` : '그 시각의 적재 실행은 없다.', '오류는 나지 않는다. 앞으로도 생기지 않을 실행을 timeout이 될 때까지 기다린다.');
      else if (right) say('good', now.many ? '3일의 24시간을 빠짐없이 본다.' : '3일 치를 적재한 실행을 본다.', now.many ? '초록 띠를 빈틈없이 채운다. 24개가 모두 성공해야 센서가 통과한다.' : '초록 띠에 딱 맞는다. 이 실행이 성공하면 센서가 통과한다.');
      else if (now.many) say('bad', '24개를 보지만 한 시간씩 밀렸다.', `${now.interval ? '4일 0시를 보고, 3일 0시는' : '2일 23시를 보고, 3일 23시는'} 보지 않는다. 모두 성공이면 그대로 통과한다.`);
      else if (now.hourly && day === 3) say('bad', '24시간 가운데 한 시간만 본다.', '나머지 23시간이 실패했어도 통과한다.');
      else if (now.hourly) say('bad', `3일이 아니라 ${which}의 한 시간을 본다.`, found[0].to > focus.mine + DAY ? '제때 도는 보고서라면 아직 생기지 않은 실행이라 기다린다.' : '그 실행이 성공해 있으면 그대로 통과한다.');
      else if (day > 3) say('bad', `3일 보고서가 ${which} 치를 보고 있다.`, '제때 도는 보고서라면 아직 생기지 않은 실행이라 기다린다. 나중에 다시 돌리면 그대로 통과한다.');
      else say('bad', `3일 보고서가 ${which} 치를 보고 있다.`, '그 실행이 성공해 있으면 그대로 통과한다. 틀렸다고 알려 주는 것이 없다.');

      const fn = now.many ? ['def hours_of_day(logical_date, **_):', '    midnight = pendulum.instance(logical_date).in_timezone(SEOUL).start_of("day")', `*    return [midnight.add(hours=hour) for hour in range(${now.first ? '1, 25' : '24'})]`, ''] : [];
      const how = now.many ? ['*    execution_date_fn=hours_of_day,'] : now.delta ? [`*    execution_delta=timedelta(hours=${now.delta}),`] : ['    # execution_delta를 적지 않음'];
      code.write([...fn, 'ExternalTaskSensor(', '    external_dag_id="load_rides",', ...how, ')']);
    },
  });

  function aim(target: number, soft: boolean) {
    const mine = 2 * DAY + now.hour;
    let next = Math.round(clamp(target, 0, DAYS * DAY - 1));
    // A finger is wider than an hour, so near midnight it means midnight.
    const near = Math.round(next / DAY) * DAY;
    if (soft && !now.hourly && Math.abs(next - near) <= 3) next = near;
    now.delta = mine - next;
    scene.redraw();
  }
  const change = (act: () => void) => () => {
    act();
    scene.redraw();
  };
  const pick = (name: string, labels: (string | Node)[], act: (index: number) => void, start = 0) => choicesFor(name, labels, (index) => change(() => act(index))(), start);
  const how = pick('찾는 방법', [mono('execution_delta'), mono('execution_date_fn')], (index) => (now.many = index === 1));
  figure.querySelector('.lab__svg')!.before(
    controls(
      pick('적재 주기', ['매일', '매시간'], (index) => (now.hourly = index === 1)),
      pick('적재 스케줄', ['간격 방식', '시점 방식'], (index) => (now.interval = index === 0)),
      pick('보고서 시각', ['0시', '6시'], (index) => (now.hour = index * 6), 1),
      how
    )
  );
  const { row } = acts([
    '맞는 값 보기',
    () => {
      const wants = now.hourly;
      if (wants !== now.many) how.group.querySelectorAll('button')[wants ? 1 : 0].click();
      now.first = now.interval ? 0 : 1;
      now.delta = now.hour - (now.interval ? 0 : DAY);
      scene.redraw();
    },
    true,
  ]);
  figure.append(row);
  scene.begin();
  figure.append(code.node);
}
