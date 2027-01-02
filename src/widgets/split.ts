// How one chain of work turns into several DAGs, and what gets lost on the way.
import { choicesFor } from '../scripts/controls';
import { drawGraph, graphHeight, type Graph, type Node } from '../scripts/graph';
import { stage } from '../scripts/stage';

type Scene = { name: string; clocks?: boolean; tone: 'good' | 'bad' | 'look'; first: string; rest: string; graph: Omit<Graph, 'cols' | 'rows'> };
const SIZE = { cols: 5, rows: 2 };
const nodes = (subs: string[], look: Node['look'] = 'task'): Node[] => [
  { id: 'rides', name: '대여 적재', sub: subs[0], at: [0, 0.5], look },
  { id: 'report', name: '일일 보고서', sub: subs[1], at: [2, 0], look },
  { id: 'month', name: '월간 보고서', sub: subs[2], at: [4, 0], look },
  { id: 'plan', name: '수요 예측', sub: subs[3], at: [2, 1], look },
];
const HOURS: [string, number][] = [['rides', 0], ['report', 1], ['plan', 2], ['month', 3]];
const EVERY = ['매시간', '매일', '매월', '6시간마다'];
const own = [
  { id: 'rides', name: 'load_rides', has: ['rides'] },
  { id: 'report', name: 'daily_report', has: ['report'] },
  { id: 'month', name: 'monthly', has: ['month'] },
  { id: 'plan', name: 'forecast', has: ['plan'] },
];

const SCENES: Scene[] = [
  {
    name: '시계만 본다',
    clocks: true,
    tone: 'bad',
    first: '서로를 모른다.',
    rest: '시작 시각만 넉넉히 띄워 두었다. 앞 작업이 늦거나 실패해도 뒤 작업은 제시각에 시작한다.',
    graph: { nodes: nodes(['매시간', '1시', '1일 3시', '2시']), groups: [], edges: [] },
  },
  {
    name: '한 DAG',
    tone: 'look',
    first: '순서는 지켜진다. 대신 주기가 하나뿐이다.',
    rest: '매시간 돌 적재와 매월 돌 보고서가 한 스케줄에 묶인다. 예측만 한 달 치를 백필하거나 따로 배포하기도 어렵다.',
    graph: {
      nodes: nodes(EVERY),
      groups: [{ id: 'all', name: 'bikes: 스케줄 하나', has: ['rides', 'report', 'month', 'plan'] }],
      edges: [
        { from: 'rides', to: 'report', kind: 'flow' },
        { from: 'report', to: 'month', kind: 'flow' },
        { from: 'rides', to: 'plan', kind: 'flow' },
      ],
    },
  },
  {
    name: 'DAG을 나눈다',
    clocks: true,
    tone: 'bad',
    first: '주기는 자유로워졌는데 처음 문제가 돌아왔다.',
    rest: '데이터는 여전히 이어져 있지만 DAG 사이에는 >>를 그을 수 없다. 다시 시계만 보고 시작한다.',
    graph: {
      nodes: nodes(EVERY),
      groups: own,
      edges: [
        { from: 'rides', to: 'report', kind: 'lost' },
        { from: 'report', to: 'month', kind: 'lost' },
        { from: 'rides', to: 'plan', kind: 'lost' },
      ],
    },
  },
  {
    name: '센서로 잇는다',
    tone: 'good',
    first: '나눈 채로 순서를 되찾았다.',
    rest: '읽는 DAG마다 첫 태스크로 센서를 두고 앞 DAG의 상태를 들여다본다. 적재 DAG은 누가 자기를 보는지 몰라도 된다.',
    graph: {
      nodes: [
        ...nodes(EVERY),
        { id: 'w1', name: '센서', at: [1, 0], look: 'sensor' },
        { id: 'w2', name: '센서', at: [3, 0], look: 'sensor' },
        { id: 'w3', name: '센서', at: [1, 1], look: 'sensor' },
      ],
      groups: [
        { id: 'rides', name: 'load_rides', has: ['rides'] },
        { id: 'report', name: 'daily_report', has: ['w1', 'report'] },
        { id: 'month', name: 'monthly', has: ['w2', 'month'] },
        { id: 'plan', name: 'forecast', has: ['w3', 'plan'] },
      ],
      edges: [
        { from: 'rides', to: 'w1', kind: 'look' },
        { from: 'w1', to: 'report', kind: 'flow' },
        { from: 'report', to: 'w2', kind: 'look' },
        { from: 'w2', to: 'month', kind: 'flow' },
        { from: 'rides', to: 'w3', kind: 'look' },
        { from: 'w3', to: 'plan', kind: 'flow' },
      ],
    },
  },
];

export default function split(figure: HTMLElement) {
  let at = 0;
  const scene = stage(figure, {
    lead: '왼쪽부터 하나씩 눌러 보자. 같은 작업 네 개가 어떻게 묶이고 풀리는지 보인다.',
    height: (wide) => graphHeight(wide, SIZE),
    draw(wide) {
      const { graph, tone, first, rest, clocks } = SCENES[at];
      const { spots, w } = drawGraph(scene, wide, { ...SIZE, ...graph });
      // Whoever starts by the clock has one, and it shows the hour.
      if (clocks) {
        for (const [id, hour] of HOURS) {
          const { x, y } = spots.get(id)!;
          const turn = (hour / 12) * 2 * Math.PI;
          const [cx, cy] = [x + w - 5, y + 2];
          scene.put(`k-${id}`, 'circle', { class: 'ink', cx, cy, r: 10 }, { layer: 2 });
          scene.put(`k-${id}-h`, 'path', { class: 'hands', d: `M${cx} ${cy - 6.5}V${cy}L${cx + Math.sin(turn) * 4.5} ${cy - Math.cos(turn) * 4.5}` }, { layer: 2 });
        }
      }
      scene.say(tone, first, rest);
    },
  });
  const pick = choicesFor('잇는 방법', SCENES.map(({ name }) => name), (index) => {
    at = index;
    scene.redraw();
  });
  figure.querySelector('.lab__svg')!.before(pick.group);
  scene.begin();
}
