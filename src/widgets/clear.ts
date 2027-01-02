// What runs again after a clear, and what stays as it was. Checked on Airflow 3.4.1.
import { evenly, glide } from '../scripts/motion';
import { drawGraph, graphHeight, type Node } from '../scripts/graph';
import { acts, stage } from '../scripts/stage';

const SIZE = { cols: 5, rows: 1 };
const DAGS = [['load', 'check'], ['wait', 'report', 'send']];
const NAMES: Record<string, string> = { load: '적재', check: '검증', wait: '센서', report: '보고서', send: '메일 보내기' };

export type World = { source: number; table: number; report: number; mail: number; mails: number };
export const start = (): World => ({ source: 1, table: 1, report: 1, mail: 1, mails: 1 });
/** A clear takes the task and what comes after it in the same DAG. */
export const after = (task: string) => DAGS.map((dag) => dag.slice(dag.indexOf(task) < 0 ? dag.length : dag.indexOf(task))).flat();
export function work(world: World, task: string): World {
  if (task === 'load') return { ...world, table: world.source };
  if (task === 'report') return { ...world, report: world.table };
  if (task === 'send') return { ...world, mail: world.report, mails: world.mails + 1 };
  return world;
}

export default function clear(figure: HTMLElement) {
  let world: World = { ...start(), source: 2 };
  let line: string[] = [];
  /** v3 is read 삼, so what follows it changes. */
  const by = (version: number) => `v${version}${[0, 3, 6].includes(version % 10) ? '으로' : '로'}`;
  const is = (version: number) => `v${version}${[2, 4, 5, 9].includes(version % 10) ? '다' : '이다'}`;
  const old = (version: number) => version < world.source;

  const scene = stage(figure, {
    lead: '1월 3일의 원본에서 틀린 기록을 찾아 고쳤다. 태스크를 눌러 clear하면서 고친 값이 어디까지 가는지 보자.',
    height: (wide) => graphHeight(wide, SIZE) + 4,
    draw(wide) {
      const busy = line.length > 0;
      const subOf: Record<string, string> = {
        load: `기록 v${world.table}`,
        check: `v${world.table} 확인`,
        wait: '통과',
        report: `${by(world.report)} 만듦`,
        send: `v${world.mail} 보냄, ${world.mails}통`,
      };
      const stale: Record<string, boolean> = { load: old(world.table), check: old(world.table), wait: false, report: old(world.report), send: old(world.mail) };
      const nodes = DAGS.flat().map((id, index): Node => {
        const turn = line.indexOf(id);
        return {
          id,
          name: NAMES[id],
          sub: turn === 0 ? '도는 중' : turn > 0 ? '차례 기다림' : subOf[id],
          at: [index, 0],
          look: turn >= 0 ? 'work' : stale[id] ? 'bad' : id === 'wait' ? 'sensor' : 'good',
          label: `${NAMES[id]} clear`,
          press: () => !busy && go(id),
        };
      });
      drawGraph(scene, wide, {
        ...SIZE,
        nodes,
        groups: [
          { id: 'a', name: 'load_rides', has: DAGS[0] },
          { id: 'b', name: 'daily_report', has: DAGS[1] },
        ],
        edges: [
          { from: 'load', to: 'check', kind: 'flow' },
          { from: 'check', to: 'wait', kind: 'look' },
          { from: 'wait', to: 'report', kind: 'flow' },
          { from: 'report', to: 'send', kind: 'flow' },
        ],
      });
      const { say } = scene;
      if (busy) say('look', `${NAMES[line[0]]} 태스크가 다시 돈다.`, 'clear한 태스크와 같은 DAG의 뒤쪽 태스크가 차례로 돈다.');
      else if (old(world.table)) say('bad', world.report === world.table && world.mail === world.table ? `원본은 v${world.source}인데 모두 ${by(world.table)} 만든 것이다.` : `원본은 v${world.source}인데 적재는 아직 ${is(world.table)}.`, '적재부터 clear해 보자.');
      else if (old(world.report)) say('bad', `적재는 v${world.table}인데 보고서는 아직 ${is(world.report)}.`, '센서는 이미 통과했으니 앞이 바뀐 것을 모른다. 뒤 DAG의 센서나 보고서도 직접 clear한다.');
      else if (old(world.mail)) say('bad', '보고서는 고쳤는데 메일은 예전 것이 나가 있다.', '메일까지 clear하면 한 통이 더 나간다.');
      else say('good', `모두 ${by(world.source)} 맞았다. 메일은 ${world.mails}통 나갔다.`, world.mails > 1 ? '다시 돌리면 바깥으로 나가는 일도 다시 일어난다. 되돌릴 수 없는 일은 태스크를 따로 두고, 다시 보낼지 정해 둔다.' : '원본을 고쳐 보자.');
    },
  });
  const tick = glide(0, () => undefined);
  function go(task: string) {
    line = after(task);
    scene.redraw();
    next();
  }
  function next() {
    if (!line.length) return;
    tick.jump(0);
    tick.to(1, evenly(0.55), {
      done() {
        world = work(world, line[0]);
        line = line.slice(1);
        scene.redraw();
        next();
      },
    });
  }
  const { row } = acts(
    ['원본을 또 고치기', () => line.length || ((world = { ...world, source: world.source + 1 }), scene.redraw())],
    ['처음으로', () => ((line = []), tick.stop(), (world = { ...start(), source: 2 }), scene.redraw())]
  );
  figure.append(row);
  scene.begin();
}
