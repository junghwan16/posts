// Workers, a queue and sensors that wait, minute by minute.
import { choicesFor, code as mono, playButton } from '../scripts/controls';
import { clamp, evenly, glide, gone } from '../scripts/motion';
import { controls, rect, stage, acts } from '../scripts/stage';

export type Mode = 'poke' | 'reschedule' | 'deferrable';
type Place = 'queue' | 'slot' | 'rest' | 'done';
type Look = 'sensor' | 'work' | 'failed';
export type Spot = { place: Place; index: number; look: Look };
type Job = { token: number; kind: 'sensor' | 'load' | 'report'; left: number };
export type Piece = { slot: number; from: number; to: number; look: Look; token: number };

const LOAD = 40;
const REPORT = 8;
const EVERY = 10;
const TIMEOUT = 90;
const MOST = 600;

/** Token 0 is the load. The others are reports, each with a sensor in front. The sensors happen to be first in line. */
export function run(mode: Mode, slots: number, sensors: number) {
  const queue: Job[] = Array.from({ length: sensors }, (_, index) => ({ token: index + 1, kind: 'sensor', left: 1 }));
  queue.push({ token: 0, kind: 'load', left: LOAD });
  const at: (Job | undefined)[] = Array(slots).fill(undefined);
  const begun = new Map<number, number>();
  const resting = new Map<number, number>();
  const done: { token: number; look: Look }[] = [];
  const pieces: Piece[] = [];
  const frames: Spot[][] = [];
  let loadedAt = Infinity;
  let held = 0;
  let looks = 0;
  let minute = 0;

  for (; minute <= MOST && done.length <= sensors; minute++) {
    at.forEach((job, slot) => {
      if (!job) return;
      const { token, kind } = job;
      if (kind === 'sensor') {
        const waited = minute - begun.get(token)!;
        const ready = loadedAt <= minute;
        if (mode === 'poke' && !ready && waited < TIMEOUT) return;
        at[slot] = undefined;
        if (ready) queue.push({ token, kind: 'report', left: REPORT });
        else if (waited >= TIMEOUT) done.push({ token, look: 'failed' });
        else resting.set(token, mode === 'reschedule' ? minute + EVERY - 1 : Infinity);
      } else if (--job.left <= 0) {
        at[slot] = undefined;
        done.push({ token, look: 'work' });
        if (kind === 'load') loadedAt = minute;
      }
    });
    for (const [token, until] of [...resting]) {
      if (mode === 'deferrable' ? loadedAt > minute && minute - begun.get(token)! < TIMEOUT : until > minute) continue;
      resting.delete(token);
      queue.push({ token, kind: 'sensor', left: 1 });
    }
    for (let slot = 0; slot < slots; slot++) {
      if (at[slot] || !queue.length) continue;
      const job = queue.shift()!;
      at[slot] = job;
      if (job.kind === 'sensor') {
        if (!begun.has(job.token)) begun.set(job.token, minute);
        looks++;
      }
    }
    const frame: Spot[] = [];
    queue.forEach(({ token, kind }, index) => (frame[token] = { place: 'queue', index, look: kind === 'sensor' ? 'sensor' : 'work' }));
    at.forEach((job, slot) => {
      if (!job) return;
      const look: Look = job.kind === 'sensor' ? 'sensor' : 'work';
      frame[job.token] = { place: 'slot', index: slot, look };
      if (look === 'sensor') held++;
      const last = pieces.findLast((piece) => piece.slot === slot);
      if (last && last.to === minute && last.token === job.token && last.look === look) last.to++;
      else pieces.push({ slot, from: minute, to: minute + 1, look, token: job.token });
    });
    [...resting.keys()].sort((a, b) => a - b).forEach((token, index) => (frame[token] = { place: 'rest', index, look: 'sensor' }));
    done.forEach(({ token, look }, index) => (frame[token] = { place: 'done', index, look }));
    frames.push(frame);
  }
  return { frames, pieces, held, looks, end: minute - 1, loadedAt, began: loadedAt - LOAD, failed: done.filter(({ look }) => look === 'failed').length };
}

const MODES: Mode[] = ['poke', 'reschedule', 'deferrable'];

export default function slotsWidget(figure: HTMLElement) {
  let mode: Mode = 'poke';
  let slots = 2;
  let sensors = 3;
  let all = new Map<Mode, ReturnType<typeof run>>();
  const fresh = () => (all = new Map(MODES.map((one) => [one, run(one, slots, sensors)])));
  fresh();

  const scene = stage(figure, {
    lead: '적재 하나를 보고서 여러 개가 기다린다. 센서가 먼저 줄을 섰다. 재생하거나 아래 막대 위의 선을 끌어 보자.',
    height: (wide) => (wide < 520 ? 506 : 348) + slots * 16,
    draw(wide) {
      const { put, v, grab, say } = scene;
      const narrow = wide < 520;
      const sim = all.get(mode)!;
      const now = clamp(Math.floor(clock.get()), 0, sim.end);
      const frame = sim.frames[now];
      const [tw, th] = [narrow ? 40 : 46, 26];

      const tall = narrow ? 210 : 196;
      const third = narrow ? (wide - 10) / 2 : (wide - 2 * 18) / 3;
      const zones: Record<Place, { x: number; y: number; w: number; h: number; name: string }> = narrow
        ? {
            queue: { x: 0, y: 0, w: third, h: 150, name: '줄' },
            slot: { x: third + 10, y: 0, w: third, h: 150 + 44, name: '워커' },
            rest: { x: 0, y: 160 + 44, w: third, h: 150, name: mode === 'deferrable' ? 'triggerer' : '쉬는 중' },
            done: { x: third + 10, y: 160 + 44, w: third, h: 150, name: '끝' },
          }
        : {
            queue: { x: 0, y: 0, w: third, h: tall, name: '줄' },
            slot: { x: third + 18, y: 0, w: third, h: tall, name: '워커 자리' },
            rest: { x: 2 * (third + 18), y: 0, w: third, h: 92, name: mode === 'deferrable' ? 'triggerer가 대신 기다린다' : mode === 'reschedule' ? '다음 확인까지 쉰다' : '쉬는 곳을 쓰지 않는다' },
            done: { x: 2 * (third + 18), y: 104, w: third, h: 92, name: '끝' },
          };
      const row = 38;
      for (const [place, { x, y, w, h, name }] of Object.entries(zones)) {
        put(`z${place}`, 'rect', { class: 'tray', ...rect(x, y, w, h, 12) }, { layer: 0 });
        put(`z${place}t`, 'text', { class: 'small dim', x: x + 12, y: y + 19 }, { text: name, layer: 0 });
      }
      for (let slot = 0; slot < slots; slot++) put(`seat${slot}`, 'rect', { class: 'paper', ...rect(zones.slot.x + 10, 30 + slot * row, zones.slot.w - 20, row - 6, 8) }, { layer: 0 });

      const line = Math.max(Math.floor((third - 18) / (tw + 6)), 1);
      frame.forEach(({ place, index, look }, token) => {
        const zone = zones[place];
        const goal = place === 'slot' ? { x: zone.x + 14, y: 30 + index * row + 3 } : { x: zone.x + 11 + (index % line) * (tw + 6), y: zone.y + 29 + Math.floor(index / line) * (th + 5) };
        const [x, y] = [v(`k${token}:x`, goal.x), v(`k${token}:y`, goal.y)];
        put(`k${token}`, 'rect', { class: look === 'sensor' ? 'f-look' : look === 'failed' ? 'f-bad' : place === 'done' ? 'f-good' : 'ink', ...rect(x, y, tw, th, 8) }, { layer: 2 });
        put(`k${token}t`, 'text', { class: 'mid small bold on', x: x + tw / 2, y: y + 17.5 }, { text: token === 0 ? '적재' : look === 'sensor' ? `센서${token}` : look === 'failed' ? '실패' : `보고${token}`, layer: 2 });
      });

      // The same story as bars: one line for each seat.
      const top = (narrow ? 354 : tall) + 44;
      const longest = Math.max(...MODES.map((one) => all.get(one)!.end));
      const left = 0;
      const x = (at: number) => left + (at / longest) * (wide - left);
      put('bt', 'text', { class: 'bold', x: 0, y: top - 14 }, { text: '워커 자리마다 한 일' });
      put('bn', 'text', { class: 'small dim end', x: wide, y: top - 14 }, { text: `${now}분` });
      for (let slot = 0; slot < slots; slot++) put(`b${slot}`, 'rect', { class: 'tray', ...rect(left, top + slot * 16, wide - left, 12, 3) }, { layer: 0 });
      sim.pieces.forEach(({ slot, from, to, look }, index) => {
        put(`q${mode}${index}`, 'rect', { class: look === 'sensor' ? 'f-look' : 'ink', ...rect(x(from), top + slot * 16, Math.max(x(to) - x(from) - 0.5, 1), 12, 2), opacity: from <= now ? 1 : 0.25 });
      });
      const here = x(now);
      put('hand', 'path', { class: 'line', d: `M${here} ${top - 6}V${top + slots * 16 + 4}` }, { layer: 2 });
      grab('pull', rect(here - 22, top - 10, 44, slots * 16 + 18), '지금', `${now}분`, (at) => seek((at / wide) * longest), (by) => seek(now + by));

      const foot = top + slots * 16 + 34;
      put('ct', 'text', { class: 'bold', x: 0, y: foot }, { text: '센서가 워커를 차지한 시간' });
      const most = Math.max(...MODES.map((one) => all.get(one)!.held));
      MODES.forEach((one, index) => {
        const y = foot + 12 + index * 22;
        const { held } = all.get(one)!;
        const on = one === mode;
        put(`m${one}`, 'text', { class: `small${on ? ' bold' : ' dim'}`, x: 0, y: y + 11 }, { text: one });
        const wide0 = wide - 76 - 56;
        put(`m${one}b`, 'rect', { class: on ? 'f-look' : 'pale', ...rect(76, y + 1, v(`m${one}:w`, Math.max((held / most) * wide0, 2)), 12, 4) });
        put(`m${one}n`, 'text', { class: `small${on ? ' bold' : ' dim'}`, x: 84 + v(`m${one}:w`, Math.max((held / most) * wide0, 2)), y: y + 11 }, { text: `${held}분` });
      });

      const { failed, end, looks, loadedAt, began } = sim;
      if (failed) say('bad', `서로를 기다리다 센서 ${failed}개가 실패한다.`, `센서가 자리를 모두 차지해 정작 적재가 시작하지 못한다. 센서가 ${TIMEOUT}분 timeout으로 실패하고 나서야, ${began}분에 적재가 시작한다.`);
      else if (mode === 'poke') say('look', `${end}분에 모두 끝난다.`, `자리가 남아 적재가 함께 돌았다. ${slots - sensors === 1 ? '기다리는 보고서가 하나만 더 늘면 막힌다.' : '대신 센서도 내내 한 자리씩 쓴다.'}`);
      else if (mode === 'reschedule') say('good', `${end}분에 모두 끝난다.`, `확인할 때만 자리를 쓴다. 대신 ${EVERY}분마다 다시 줄을 서서 모두 ${looks}번 확인했고, 적재가 ${loadedAt}분에 끝나도 다음 확인 때에야 안다.`);
      else say('good', `${end}분에 모두 끝난다.`, '자리는 시작할 때와 이어서 할 때만 쓴다. 기다림은 triggerer가 한꺼번에 맡는다.');
    },
  });
  const clock = glide(24, () => scene.redraw());

  let playing = false;
  const stop = () => {
    playing = false;
    clock.stop();
    toggle.show(clock.get() >= all.get(mode)!.end ? '처음부터' : '재생');
  };
  const seek = (next: number) => {
    stop();
    clock.jump(clamp(Math.round(next), 0, all.get(mode)!.end));
    toggle.show(clock.get() >= all.get(mode)!.end ? '처음부터' : '재생');
  };
  const toggle = playButton(() => {
    if (playing) return stop();
    const { end } = all.get(mode)!;
    if (clock.get() >= end) clock.jump(0);
    playing = true;
    toggle.show('멈춤');
    clock.to(end, evenly((end - clock.get()) / 14), { done: stop });
  });
  gone(figure, () => playing && stop());
  const change = (act: () => void) => {
    act();
    fresh();
    seek(Math.min(clock.get(), all.get(mode)!.end));
    scene.redraw();
  };
  figure.querySelector('.lab__svg')!.before(
    controls(
      choicesFor('기다리는 방법', MODES.map((one) => mono(one)), (index) => change(() => (mode = MODES[index]))),
      choicesFor('워커 자리', ['1', '2', '3', '4'], (index) => change(() => (slots = index + 1)), 1),
      choicesFor('기다리는 보고서', ['1', '2', '3', '4', '5'], (index) => change(() => (sensors = index + 1)), 2)
    )
  );
  const { row } = acts();
  row.append(toggle.node);
  figure.append(row);
  scene.begin();
}
