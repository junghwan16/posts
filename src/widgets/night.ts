// One night, two reports: one that trusts the clock and one that looks whether the load is over.
import { playButton } from '../scripts/controls';
import { clamp, evenly, glide, gone } from '../scripts/motion';
import { RIDES, acts, comma, rect, stage, sum } from '../scripts/stage';

const END = 180;
const START = 60;
const WRITES = 14;
const EVERY = 10;
/** The sensor looks every ten minutes, so it gets to know at the next look. */
const noticed = (end: number) => START + Math.max(Math.ceil((end - START) / EVERY - 1e-9), 0) * EVERY;
const spell = (minutes: number) => `${Math.floor(minutes / 60)}시 ${String(Math.round(minutes % 60)).padStart(2, '0')}분`;
/** How many whole hours of rides are in the table after some minutes of loading */
export const loaded = (minutes: number, takes: number) => Math.floor(clamp(minutes / takes, 0, 1) * 24 + 1e-9);

export default function night(figure: HTMLElement) {
  let takes = 100;
  const all = sum(RIDES);

  const scene = stage(figure, {
    lead: '적재 막대의 끝을 끌어 적재가 늦어진 밤을 만들어 보자.',
    height: () => 372,
    draw(wide) {
      const { put, v, grab, say } = scene;
      const now = clock.get();
      const last = v('takes', takes);
      const x = (at: number) => 1 + (at / END) * (wide - 2);
      for (const hour of [0, 1, 2, 3]) {
        if (hour) put(`h${hour}`, 'path', { class: 'rule', d: `M${x(hour * 60)} 20V186` }, { layer: 0 });
        put(`h${hour}t`, 'text', { class: `axis${hour === 3 ? ' end' : hour ? ' mid' : ''}`, x: x(hour * 60), y: 12 }, { text: `${hour}시`, layer: 0 });
      }

      put('at', 'text', { class: 'bold halo', x: 0, y: 42 }, { text: 'load_rides' });
      put('ab', 'rect', { class: 'pale', ...rect(x(0), 50, x(last) - x(0), 16, 8) });
      put('af', 'rect', { class: 'ink', ...rect(x(0), 50, x(Math.min(now, last)) - x(0), 16, 8) });
      const end = x(last);
      put('ak', 'circle', { class: 'ring', cx: end, cy: 58, r: 9 }, { layer: 2 });
      const left = end > wide - 120;
      put('al', 'text', { class: `small dim halo${left ? ' end' : ''}`, x: left ? end - 16 : end + 16, y: left ? 42 : 62 }, { text: `${spell(takes)}에 끝남` });
      grab('pull', rect(end - 22, 36, 44, 44), '적재가 끝나는 때', spell(takes), (at) => set((at / wide) * END), (by) => set(takes + by * 5));

      const lines = [
        { key: 'b', y: 92, name: '1시에 시작하는 보고서', starts: START },
        { key: 'c', y: 142, name: '센서로 기다리는 보고서', starts: v('starts', noticed(takes)) },
      ];
      for (const { key, y, name, starts } of lines) {
        const on = now >= starts;
        const wrong = key === 'b' && takes > START;
        put(`${key}t`, 'text', { class: 'bold halo', x: 0, y }, { text: name });
        put(`${key}l`, 'path', { class: 'rule', d: `M${x(starts)} 66V${y + 8}`, 'stroke-dasharray': '2 3' }, { layer: 0 });
        if (on) put(`${key}r`, 'rect', { class: wrong ? 'f-bad' : 'f-good', ...rect(x(starts), y + 8, x(Math.min(now, starts + WRITES)) - x(starts), 16, 5) });
      }
      for (let at = START; at < noticed(takes); at += EVERY) {
        if (at > now) break;
        put(`s${at}`, 'circle', { class: 'f-look', cx: x(at) + 4, cy: 158, r: 4 });
      }
      put('now', 'path', { class: 'line', d: `M${x(now)} 24V186`, opacity: now >= END ? 0 : 1 }, { layer: 2 });

      const gap = wide < 480 ? 14 : 36;
      const each = (wide - gap) / 2;
      lines.forEach(({ key, starts }, index) => {
        const from = index * (each + gap);
        const begun = now >= starts;
        const has = loaded(begun ? starts : now, last);
        const bar = each / 24;
        RIDES.forEach((rides, hour) => {
          const tall = (rides / 462) * 74;
          const inside = hour < has;
          const look = !begun ? (inside ? 'pale' : 'tray') : inside ? 'ink' : 'gap';
          put(`${key}${hour}`, 'rect', { class: look, ...rect(from + hour * bar + 0.5, 298 - tall, bar - 1.5, tall, 1.5) });
        });
        const count = sum(RIDES.slice(0, has));
        put(`${key}n`, 'text', { class: `big${begun && has < 24 ? ' bad' : ''}`, x: from, y: 328 }, { text: begun ? `${comma(count)}건` : '아직' });
        put(`${key}w`, 'text', { class: 'small dim', x: from, y: 348 }, {
          text: !begun ? '시작 전' : has < 24 ? `실제보다 ${Math.round((1 - count / all) * 100)}% 적다` : '하루치를 모두 셌다',
        });
        put(`${key}x0`, 'text', { class: 'axis', x: from, y: 212 }, { text: index ? '기다린 보고서가 센 대여' : '1시 보고서가 센 대여' });
      });

      const has = loaded(START, takes);
      if (has === 24) say('good', '둘 다 하루치를 모두 셌다.', '적재가 1시까지 끝났다. 이런 날만 있다면 시각만 맞춰도 된다.');
      else say('bad', `1시 보고서는 ${has}시간치만 세고 성공으로 끝났다.`, `${has <= 18 ? '가장 붐비는 저녁 6시가 통째로 빠졌다. ' : ''}적재도 보고서도 성공이라 오류는 어디에도 없다.`);
    },
  });
  const clock = glide(END, () => scene.redraw());
  const set = (next: number) => {
    takes = Math.round(clamp(next, 20, 165) / 5) * 5;
    clock.jump(END);
    toggle.show('재생');
    scene.redraw();
  };
  let playing = false;
  const stop = () => {
    playing = false;
    clock.stop();
    toggle.show('재생');
  };
  const toggle = playButton(() => {
    if (playing) return stop();
    playing = true;
    toggle.show('멈춤');
    if (clock.get() >= END) clock.jump(0);
    clock.to(END, evenly(((END - clock.get()) / END) * 5), { done: stop });
  });
  gone(figure, () => playing && (stop(), clock.jump(END)));
  const { row } = acts();
  row.append(toggle.node);
  figure.append(row);
  scene.begin();
}
