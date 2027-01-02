// One look of a sensor, step by step. The order of the checks is that of ExternalTaskSensor.poke(), run on Airflow 3.4.1.
import { choicesFor, code as mono } from '../scripts/controls';
import { clamp, evenly, glide, gone } from '../scripts/motion';
import { acts, codeBlock, controls, rect, stage } from '../scripts/stage';

export type State = 'success' | 'failed' | 'skipped' | 'running';
export type Verdict = 'pass' | 'fail' | 'wait' | 'timeout';
const NAMES: Record<State, string> = { success: '성공', failed: '실패', skipped: '건너뜀', running: '도는 중' };
const ORDER: State[] = ['success', 'failed', 'skipped', 'running'];
const LAST = 12;
/** What is still running is done by the fifth look. */
const DONE = 5;

/** The state of a run comes from its last task. Here that is a cleanup that runs whatever happened before it. */
export const runOf = (load: State): State => (load === 'running' ? load : 'success');
export function judge(loads: State[], task: boolean, strict: boolean, at: number) {
  const seen = loads.map((load) => (load === 'running' && at >= DONE ? 'success' : load)).map((load) => (task ? load : runOf(load)));
  const bad = strict ? seen.filter((state) => state === 'failed' || (task && state === 'skipped')).length : 0;
  const good = seen.filter((state) => state === 'success').length;
  const verdict: Verdict = bad ? 'fail' : good === 24 ? 'pass' : at >= LAST ? 'timeout' : 'wait';
  return { seen, bad, good, verdict };
}

export default function poke(figure: HTMLElement) {
  const loads: State[] = Array.from({ length: 24 }, () => 'success');
  loads[14] = 'skipped';
  let picked = 14;
  let task = false;
  let strict = false;
  let looks = 0;
  const code = codeBlock();

  const scene = stage(figure, {
    lead: '시간 칸을 누르면 그 시간의 적재 결과가 바뀐다. 센서가 무엇을 세는지 아래에서 따라가 보자.',
    height: (wide) => (wide < 520 ? 408 : 308),
    draw(wide) {
      const { put, v, say } = scene;
      const narrow = wide < 520;
      const each = wide / 24;
      const now = judge(loads, task, strict, looks);
      const shown = loads.map((load) => (load === 'running' && looks >= DONE ? 'success' : load));
      const rows = [
        { key: 'a', y: 24, name: 'load 태스크', states: shown, on: task },
        { key: 'b', y: 82, name: 'DAG 실행', states: shown.map(runOf), on: !task },
      ];
      for (const { key, y, name, states, on } of rows) {
        put(`${key}t`, 'text', { class: `bold${on ? ' look' : ' dim'}`, x: 0, y: y - 8 }, { text: on ? `${name}: 센서가 보는 것` : name });
        states.forEach((state, hour) => {
          const [left, size] = [hour * each + 1, each - 2];
          const look = { success: 'w-good', failed: 'f-bad', skipped: 'gap', running: 'w-look' }[state];
          put(`${key}${hour}`, 'rect', { class: look, ...rect(left, y, size, 30, 3), opacity: on ? 1 : 0.5 });
          if (state === 'success') put(`${key}${hour}s`, 'circle', { class: 'f-good', cx: left + size / 2, cy: y + 15, r: 2.5, opacity: on ? 1 : 0.5 });
          if (state === 'running') put(`${key}${hour}d`, 'rect', { class: 'f-look', ...rect(left, y + 30 - 24 * ((looks + 1) / (DONE + 1)), size, 24 * ((looks + 1) / (DONE + 1)), 3), opacity: on ? 1 : 0.5 });
        });
      }
      put('frame', 'rect', { class: 'frame', ...rect(-2, v('frame', task ? 21 : 79), wide + 4, 36, 7) }, { layer: 2 });
      const beam = sweep.get();
      if (beam > 0 && beam < 1) put('beam', 'rect', { class: 'w-look', ...rect(beam * (wide + 60) - 60, task ? 21 : 79, 60, 36, 7) }, { layer: 2 });
      put('mark', 'path', { class: 'ink', d: 'M0 0l5 7h-10z', transform: `translate(${v('mark', (picked + 0.5) * each)} 115)` });
      for (const hour of [0, 6, 12, 18, 23]) if (Math.abs(hour - picked) * each > (hour === 0 || hour === 23 ? 66 : 54)) put(`x${hour}`, 'text', { class: `axis${hour === 0 ? '' : hour === 23 ? ' end' : ' mid'}`, x: hour === 0 ? 0 : hour === 23 ? wide : (hour + 0.5) * each, y: 134 }, { text: `${hour}시` });
      put('mt', 'text', { class: 'small bold mid', x: clamp((picked + 0.5) * each, 34, wide - 34), y: 134 }, { text: `${picked}시 ${NAMES[shown[picked]]}` });

      // Two checks and what comes of them, in the order of the code.
      const gap = narrow ? 8 : 14;
      const box = narrow ? wide : (wide - 2 * gap) / 3;
      const tone = { pass: 'good', fail: 'bad', wait: 'look', timeout: 'bad' }[now.verdict];
      const steps = [
        { name: '1. failed_states에 있는 것', text: strict ? `${now.bad}개${now.bad ? ': 바로 실패' : ''}` : '적지 않아 세지 않는다', look: now.bad ? 'w-bad' : 'paper', words: now.bad ? 'bad' : strict ? '' : 'dim' },
        { name: '2. allowed_states인 것', text: now.bad ? '여기까지 오지 않는다' : `${now.good} / 24개`, look: now.bad ? 'tray' : now.good === 24 ? 'w-good' : 'paper', words: now.bad ? 'dim' : now.good === 24 ? 'good' : '' },
        { name: '이번 확인의 결과', text: { pass: '통과', fail: '실패', wait: '아직. 조금 뒤 다시', timeout: 'timeout으로 실패' }[now.verdict], look: `w-${tone}`, words: tone },
      ];
      steps.forEach(({ name, text, look, words }, index) => {
        const [left, y] = narrow ? [0, 154 + index * (52 + gap)] : [index * (box + gap), 154];
        put(`g${index}`, 'rect', { class: 'paper', ...rect(left, y, box, 52, 9) });
        put(`g${index}w`, 'rect', { class: look, ...rect(left, y, box, 52, 9) });
        put(`g${index}n`, 'text', { class: 'small dim', x: left + 12, y: y + 20 }, { text: name });
        put(`g${index}t`, 'text', { class: `bold ${words}`, x: left + 12, y: y + 40 }, { text });
      });

      const base = narrow ? 352 : 240;
      put('tn', 'text', { class: 'small dim', x: 0, y: base }, { text: narrow ? '10분마다 확인, timeout 2시간' : '10분마다 확인한다. timeout은 2시간이다.' });
      const x = (at: number) => 8 + (at / LAST) * (wide - 16);
      put('tl', 'path', { class: 'rule', d: `M${x(0)} ${base + 22}H${x(LAST)}` });
      for (let at = 0; at <= LAST; at++) {
        const past = judge(loads, task, strict, at).verdict;
        const look = at > looks ? 'pale' : past === 'pass' ? 'f-good' : past === 'wait' ? 'f-look' : 'f-bad';
        put(`t${at}`, 'circle', { class: look, cx: x(at), cy: base + 22, r: v(`t${at}:r`, at === looks ? 8 : at < looks ? 5 : 2.5) });
      }
      put('tstart', 'text', { class: 'axis', x: 0, y: base + 50 }, { text: '0분' });
      put('tend', 'text', { class: 'axis end', x: wide, y: base + 50 }, { text: '2시간' });

      const missing = loads.flatMap((load, hour) => (load === 'skipped' || load === 'failed' ? [hour] : []));
      const these = missing.length === 1 ? `${missing[0]}시가` : `${missing.length}개 시간이`;
      if (now.verdict === 'pass' && missing.length) say('bad', `통과했는데 보고서에는 ${these} 없다.`, '마지막의 정리 태스크가 성공해서 DAG 실행은 24개 모두 성공이다. load 태스크를 보게 바꿔 보자.');
      else if (now.verdict === 'pass') say('good', '통과한다.', '보는 것 24개가 모두 성공했다. 이제 보고서가 시작한다.');
      else if (now.verdict === 'fail') say('bad', '보자마자 실패한다.', 'retries가 0이면 여기서 끝나 바로 안다. 앞 DAG을 고친 뒤 센서부터 그 아래까지 clear한다.');
      else if (now.verdict === 'timeout') say('bad', '2시간을 기다리고 나서야 실패한다.', 'retries를 적어 두었어도 다시 시도하지 않는다.');
      else say('look', '이번에는 넘어가고 다시 확인한다.', task && missing.length ? '성공이 24개가 되지 못한다. 그 안에 앞 DAG을 고쳐 다시 돌리면 이어서 통과한다.' : '아직 도는 적재가 끝나면 통과한다.');

      code.write([
        'ExternalTaskSensor(',
        '    external_dag_id="load_rides",',
        ...(task ? ['*    external_task_id="load",'] : ['    # external_task_id를 적지 않으면 DAG 실행을 본다']),
        '    execution_date_fn=hours_of_day,',
        ...(strict ? [`*    failed_states=${task ? '["failed", "skipped", "upstream_failed"]' : '["failed"]'},`] : []),
        '    poke_interval=timedelta(minutes=10),',
        '    timeout=timedelta(hours=2),',
        ')',
      ]);
    },
  });
  const sweep = glide(1, () => scene.redraw());

  let playing = false;
  const stop = () => {
    playing = false;
    sweep.jump(1);
  };
  const again = () => {
    stop();
    looks = 0;
    scene.redraw();
  };
  /** Looks again and again until there is an answer. */
  function go() {
    if (judge(loads, task, strict, looks).verdict !== 'wait') return stop();
    sweep.jump(0);
    sweep.to(1, evenly(0.42), {
      done() {
        if (!playing) return;
        looks++;
        scene.redraw();
        go();
      },
    });
  }
  function turn(hour: number) {
    if (hour === picked) loads[hour] = ORDER[(ORDER.indexOf(loads[hour]) + 1) % ORDER.length];
    else if (loads[hour] === 'success') loads[hour] = loads[picked] === 'success' ? 'failed' : loads[picked];
    picked = hour;
    again();
  }

  figure.querySelector('.lab__svg')!.before(
    controls(
      choicesFor('볼 대상', ['DAG 실행 전체', mono('load')], (index) => ((task = index === 1), again())),
      choicesFor('failed_states', ['적지 않음', '적음'], (index) => ((strict = index === 1), again()))
    )
  );
  const { row } = acts(
    [
      '끝날 때까지 확인하기',
      () => {
        again();
        playing = true;
        go();
      },
      true,
    ],
    ['고른 시간 바꾸기', () => turn(picked)],
    ['모두 성공으로', () => (loads.fill('success'), again())]
  );
  figure.append(row);
  scene.begin();
  figure.append(code.node);
  gone(figure, () => playing && again());

  // One strip over all the hours, so the keyboard passes it in a single step.
  const strip = scene.put('strip', 'rect', { class: 'hit', x: 0, y: 0, width: '100%', height: 138, tabindex: 0, role: 'group' }, { layer: 3, label: '시간별 적재 결과. 화살표로 고르고 스페이스로 바꾼다.' });
  const drawn = strip.cloneNode() as SVGElement;
  scene.svg.append(drawn);
  drawn.addEventListener('click', (event) => {
    const box = drawn.getBoundingClientRect();
    turn(clamp(Math.floor(((event.clientX - box.left) / box.width) * 24), 0, 23));
  });
  drawn.addEventListener('keydown', (event) => {
    const { key } = event as KeyboardEvent;
    const by = { ArrowLeft: -1, ArrowRight: 1 }[key];
    if (by) picked = clamp(picked + by, 0, 23);
    else if (key === ' ' || key === 'Enter') return event.preventDefault(), turn(picked);
    else return;
    event.preventDefault();
    drawn.setAttribute('aria-label', `${picked}시 ${NAMES[loads[picked]]}`);
    scene.redraw();
  });
}
