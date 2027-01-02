// What two updated assets start: with their days ignored, and with their days matched. Run on Airflow 3.4.1.
import { acts, rect, stage } from '../scripts/stage';

const DAYS = [2, 3, 4, 5];
const NAMES = ['대여 기록', '날씨'];
export type Update = { asset: number; day: number };

/** [rides, weather]: starts when both have something, and takes everything that has come by then. */
export function plain(updates: Update[]) {
  const runs: number[][][] = [];
  let box: number[][] = [[], []];
  for (const { asset, day } of updates) {
    box[asset].push(day);
    if (box.every((days) => days.length)) {
      runs.push(box);
      box = [[], []];
    }
  }
  return { runs, box };
}
/** By partition: each day has a box of its own. */
export function parted(updates: Update[]) {
  const runs: number[] = [];
  const boxes = new Map(DAYS.map((day) => [day, [false, false]]));
  for (const { asset, day } of updates) {
    const box = boxes.get(day)!;
    box[asset] = true;
    if (box.every(Boolean)) {
      runs.push(day);
      boxes.set(day, [false, false]);
    }
  }
  return { runs, boxes };
}
const list = (days: number[]) => [...new Set(days)].map((day) => `${day}일`).join(', ');

export default function events(figure: HTMLElement) {
  let updates: Update[] = [{ asset: 0, day: 4 }, { asset: 1, day: 3 }];
  const scene = stage(figure, {
    lead: '칸을 누르면 그날의 데이터가 갱신된다. 같은 순서로 갱신될 때 두 방식이 언제 실행을 만드는지 견주어 보자.',
    height: (wide) => (wide < 520 ? 482 : 316),
    draw(wide) {
      const { put, v, say } = scene;
      const narrow = wide < 520;
      const label = narrow ? 62 : 84;
      const each = (wide - label) / DAYS.length;
      DAYS.forEach((day, index) => put(`d${day}`, 'text', { class: 'axis mid', x: label + (index + 0.5) * each, y: 12 }, { text: `1월 ${day}일` }));
      NAMES.forEach((name, asset) => {
        const y = 22 + asset * 46;
        put(`n${asset}`, 'text', { class: 'bold', x: 0, y: y + 25 }, { text: name });
        DAYS.forEach((day, index) => {
          const times = updates.filter((one) => one.asset === asset && one.day === day).length;
          const last = updates.at(-1);
          const key = `c${asset}${day}`;
          put(key, 'rect', { class: times ? 'ink' : 'paper', ...rect(label + index * each + 3, y, each - 6, 40, 9) });
          put(`${key}t`, 'text', { class: `mid small${times ? ' on bold' : ' dim'}`, x: label + (index + 0.5) * each, y: y + 25 }, { text: times ? (times > 1 ? `${times}번` : '갱신') : '누르기' });
          if (last && last.asset === asset && last.day === day) put('last', 'rect', { class: 'frame', ...rect(v('last:x', label + index * each), v('last:y', y - 3), each, 46, 12) }, { layer: 2 });
          put(`${key}h`, 'rect', { class: 'hit', ...rect(label + index * each + 3, y, each - 6, 40, 9) }, { layer: 3, label: `${name} 1월 ${day}일 갱신`, press: () => ((updates = [...updates, { asset, day }].slice(-16)), scene.redraw()) });
        });
      });

      const gap = 16;
      const half = narrow ? wide : (wide - gap) / 2;
      const top = 128;
      const panel = narrow ? 168 : 184;
      const [one, two] = [
        { x: 0, y: top },
        narrow ? { x: 0, y: top + panel + 14 } : { x: half + gap, y: top },
      ];
      for (const [key, at, name] of [['a', one, 'Asset만'], ['b', two, '파티션까지']] as const) {
        put(`${key}p`, 'rect', { class: 'tray', ...rect(at.x, at.y, half, panel, 12) }, { layer: 0 });
        put(`${key}pt`, 'text', { class: 'bold', x: at.x + 14, y: at.y + 24 }, { text: name });
      }

      const all = plain(updates);
      const waiting = all.box.map((days, asset) => (days.length ? `${NAMES[asset]} ${list(days)}` : '')).filter(Boolean).join(', ');
      put('aw', 'text', { class: 'small dim', x: one.x + 14, y: one.y + 44 }, { text: waiting ? `모아 둔 것: ${waiting}` : '모아 둔 것이 없다' });
      const shown = all.runs.slice(-3);
      const wrong = ([a, b]: number[][]) => list(a) !== list(b);
      shown.forEach((run, index) => {
        const number = all.runs.length - shown.length + index + 1;
        const y = one.y + 56 + index * 38;
        const bad = wrong(run);
        put(`ar${number}`, 'rect', { class: bad ? 'w-bad' : 'w-good', ...rect(one.x + 12, v(`ar${number}:y`, y), half - 24, 32, 8) });
        put(`ar${number}t`, 'text', { class: `small bold ${bad ? 'bad' : 'good'}`, x: one.x + 24, y: v(`ar${number}:y`, y) + 20.5 }, { text: `실행 ${number}: 대여 ${list(run[0])} + 날씨 ${list(run[1])}` });
      });
      if (!shown.length) put('ae', 'text', { class: 'small dim', x: one.x + 14, y: one.y + 76 }, { text: '아직 실행이 없다' });

      const days = parted(updates);
      const ready = new Set(days.runs);
      put('bw', 'text', { class: 'small dim', x: two.x + 14, y: two.y + 44 }, { text: '날짜마다 따로 모은다' });
      const box = (half - 24 - 18) / 4;
      DAYS.forEach((day, index) => {
        const x = two.x + 12 + index * (box + 6);
        const y = two.y + 56;
        const has = days.boxes.get(day)!;
        put(`b${day}`, 'rect', { class: 'paper', ...rect(x, y, box, 70, 8) });
        has.forEach((on, asset) => {
          const fill = on || (ready.has(day) && !has.some(Boolean));
          put(`b${day}${asset}`, 'rect', { class: fill ? (ready.has(day) && !has.some(Boolean) ? 'f-good' : 'ink') : 'tray', ...rect(x + 5, y + 5 + asset * 31, box - 10, 29, 5) });
          put(`b${day}${asset}t`, 'text', { class: `mid small ${fill ? 'on bold' : 'dim'}`, x: x + box / 2, y: y + 24 + asset * 31 }, { text: asset ? '날씨' : '대여' });
        });
        const count = days.runs.filter((one) => one === day).length;
        put(`b${day}r`, 'text', { class: `mid small${count ? ' good bold' : ' dim'}`, x: x + box / 2, y: y + 88 }, { text: count ? (count > 1 ? `실행 ${count}번` : `${day}일 실행`) : `${day}일` });
      });

      const bad = all.runs.filter(wrong).length;
      if (!updates.length) say('plain', '아직 갱신된 것이 없다.', '두 줄에서 하나씩 눌러 보자. 날짜를 다르게 누르면 차이가 드러난다.');
      else if (bad) say('bad', `Asset만 보면 날짜가 어긋난 실행이 ${bad}번 생겼다.`, `둘 다 갱신됐다는 조건은 채웠기 때문이다. 파티션까지 보면 ${days.runs.length ? '같은 날짜가 모인 날만 시작한다' : '같은 날짜가 모일 때까지 시작하지 않는다'}.`);
      else if (all.runs.length) say('good', '이번에는 둘의 결과가 같다.', '갱신이 같은 날짜끼리 짝지어 왔을 때만 그렇다. 지난 날을 하나 고쳐서 다시 올려 보자.');
      else say('look', '한쪽만 갱신됐다.', '두 방식 모두 나머지 하나를 기다린다.');
    },
  });
  const { row } = acts(['하나 되돌리기', () => ((updates = updates.slice(0, -1)), scene.redraw())], ['비우기', () => ((updates = []), scene.redraw())]);
  figure.append(row);
  scene.begin();
}
