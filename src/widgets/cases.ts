// Where a sensor is used: five shapes, each with the code it takes.
import { choicesFor } from '../scripts/controls';
import { drawGraph, graphHeight, type Graph } from '../scripts/graph';
import { codeBlock, stage } from '../scripts/stage';

type Case = { name: string; first: string; rest: string; graph: Graph; code: string[] };

const CASES: Case[] = [
  {
    name: '여러 원천',
    first: '둘 다 준비되어야 시작한다.',
    rest: '원천마다 센서를 하나씩 둔다. 필요한 태스크에만 이으면, 한쪽이 늦어도 그것이 필요 없는 태스크는 먼저 돈다.',
    graph: {
      cols: 4,
      rows: 2,
      nodes: [
        { id: 'a', name: '대여 적재', at: [0, 0] },
        { id: 'b', name: '날씨 적재', at: [0, 1] },
        { id: 'wa', name: '센서', sub: '대여', at: [1, 0], look: 'sensor' },
        { id: 'wb', name: '센서', sub: '날씨', at: [1, 1], look: 'sensor' },
        { id: 'x', name: '날씨별 대여', at: [2, 0.5] },
        { id: 'y', name: '보고서', at: [3, 0.5] },
      ],
      groups: [
        { id: 'a', name: 'load_rides', has: ['a'] },
        { id: 'b', name: 'load_weather', has: ['b'] },
        { id: 'c', name: 'weather_report', has: ['wa', 'wb', 'x', 'y'] },
      ],
      edges: [
        { from: 'a', to: 'wa', kind: 'look' },
        { from: 'b', to: 'wb', kind: 'look' },
        { from: 'wa', to: 'x', kind: 'flow' },
        { from: 'wb', to: 'x', kind: 'flow' },
        { from: 'x', to: 'y', kind: 'flow' },
      ],
    },
    code: ['wait_for_rides = ExternalTaskSensor(external_dag_id="load_rides", ...)', 'wait_for_weather = ExternalTaskSensor(external_dag_id="load_weather", ...)', '', '*[wait_for_rides, wait_for_weather] >> join >> report'],
  },
  {
    name: '다른 팀',
    first: '적재가 아니라 검증을 기다린다.',
    rest: '배차팀이 알아야 할 것은 데이터팀의 검증 태스크 하나뿐이다. 데이터팀은 누가 자기 데이터를 쓰는지 몰라도 된다.',
    graph: {
      cols: 4,
      rows: 1,
      nodes: [
        { id: 'a', name: '적재', at: [0, 0] },
        { id: 'b', name: '건수 검증', at: [1, 0] },
        { id: 'wa', name: '센서', sub: '검증', at: [2, 0], look: 'sensor' },
        { id: 'x', name: '재배치 계획', at: [3, 0] },
      ],
      groups: [
        { id: 'a', name: '데이터팀 load_rides', has: ['a', 'b'] },
        { id: 'c', name: '배차팀 rebalance', has: ['wa', 'x'] },
      ],
      edges: [
        { from: 'a', to: 'b', kind: 'flow' },
        { from: 'b', to: 'wa', kind: 'look' },
        { from: 'wa', to: 'x', kind: 'flow' },
      ],
    },
    code: ['ExternalTaskSensor(', '    external_dag_id="load_rides",', '*    external_task_id="check_count",', '    failed_states=["failed", "skipped", "upstream_failed"],', ')'],
  },
  {
    name: '시간별에서 하루로',
    first: '센서 하나가 실행 24개를 본다.',
    rest: '마지막 23시만 보면 안 된다. 23시가 성공했어도 낮의 어느 한 시간은 실패했을 수 있다.',
    graph: {
      cols: 3,
      rows: 3,
      nodes: [
        { id: 'a', name: '0시 적재', at: [0, 0] },
        { id: 'b', name: '⋯ 22개', at: [0, 1], look: 'faint' },
        { id: 'd', name: '23시 적재', at: [0, 2] },
        { id: 'wa', name: '센서', sub: '24개', at: [1, 1], look: 'sensor' },
        { id: 'x', name: '일일 보고서', at: [2, 1] },
      ],
      groups: [
        { id: 'a', name: 'load_rides: 매시간', has: ['a', 'b', 'd'] },
        { id: 'c', name: 'daily_report: 매일', has: ['wa', 'x'] },
      ],
      edges: [
        { from: 'a', to: 'wa', kind: 'look' },
        { from: 'b', to: 'wa', kind: 'look' },
        { from: 'd', to: 'wa', kind: 'look' },
        { from: 'wa', to: 'x', kind: 'flow' },
      ],
    },
    code: ['ExternalTaskSensor(', '    external_dag_id="load_rides",', '    external_task_id="load",', '*    execution_date_fn=hours_of_day,  # 시각 24개를 돌려준다', ')'],
  },
  {
    name: '모델 학습',
    first: '기다림이 두 번 있고, 기다리는 것이 다르다.',
    rest: '앞의 센서는 다른 DAG을 본다. 뒤의 센서는 Airflow 밖에서 도는 학습 작업이 끝났는지 본다. 이쪽은 ExternalTaskSensor가 아니라 그 서비스의 센서를 쓴다.',
    graph: {
      cols: 5,
      rows: 1,
      nodes: [
        { id: 'a', name: '특징 만들기', at: [0, 0] },
        { id: 'wa', name: '센서', sub: '다른 DAG', at: [1, 0], look: 'sensor' },
        { id: 'x', name: '학습 요청', at: [2, 0] },
        { id: 'wb', name: '센서', sub: '바깥 작업', at: [3, 0], look: 'sensor' },
        { id: 'y', name: '모델 교체', at: [4, 0] },
      ],
      groups: [
        { id: 'a', name: 'features', has: ['a'] },
        { id: 'c', name: 'train_demand_model', has: ['wa', 'x', 'wb', 'y'] },
      ],
      edges: [
        { from: 'a', to: 'wa', kind: 'look' },
        { from: 'wa', to: 'x', kind: 'flow' },
        { from: 'x', to: 'wb', kind: 'flow' },
        { from: 'wb', to: 'y', kind: 'flow' },
      ],
    },
    code: ['*wait_for_features = ExternalTaskSensor(external_dag_id="features", ...)', 'submit = submit_training()', 'wait_for_training = ...  # 학습 서비스의 센서', '', 'wait_for_features >> submit >> wait_for_training >> swap_model'],
  },
  {
    name: '감시',
    first: '데이터를 읽지 않고, 끝났는지만 확인한다.',
    rest: '중요한 DAG들이 정해진 시각까지 끝났는지 한곳에서 본다. 늦으면 센서가 timeout으로 실패하고 알림이 나간다. 알림 태스크가 성공하면 이 DAG의 실행은 성공으로 남으니, 실행 상태로 판단하지 않는다.',
    graph: {
      cols: 3,
      rows: 3,
      nodes: [
        { id: 'a', name: '대여 적재', at: [0, 0] },
        { id: 'b', name: '날씨 적재', at: [0, 1] },
        { id: 'd', name: '일일 보고서', at: [0, 2] },
        { id: 'wa', name: '센서', at: [1, 0], look: 'sensor' },
        { id: 'wb', name: '센서', at: [1, 1], look: 'sensor' },
        { id: 'wd', name: '센서', at: [1, 2], look: 'sensor' },
        { id: 'x', name: '늦으면 알림', at: [2, 1] },
      ],
      groups: [
        { id: 'a', name: 'load_rides', has: ['a'] },
        { id: 'b', name: 'load_weather', has: ['b'] },
        { id: 'd', name: 'daily_report', has: ['d'] },
        { id: 'c', name: 'morning_check: 매일 7시', has: ['wa', 'wb', 'wd', 'x'] },
      ],
      edges: [
        { from: 'a', to: 'wa', kind: 'look' },
        { from: 'b', to: 'wb', kind: 'look' },
        { from: 'd', to: 'wd', kind: 'look' },
        { from: 'wa', to: 'x', kind: 'flow' },
        { from: 'wb', to: 'x', kind: 'flow' },
        { from: 'wd', to: 'x', kind: 'flow' },
      ],
    },
    code: ['for dag_id in ["load_rides", "load_weather", "daily_report"]:', '    wait = ExternalTaskSensor(', '        task_id=f"check_{dag_id}",', '        external_dag_id=dag_id,', '        execution_delta=gap[dag_id],  # DAG마다 시작 시각이 다르다', '*        timeout=timedelta(hours=1),', '    )', '*    wait >> alert  # alert의 trigger_rule은 "one_failed"'],
  },
];

export default function cases(figure: HTMLElement) {
  let at = 0;
  const code = codeBlock();
  const scene = stage(figure, {
    lead: '구조를 고르면 그림과 코드가 함께 바뀐다. 파란 것이 센서다.',
    height: (wide) => graphHeight(wide, CASES[at].graph),
    draw(wide) {
      const one = CASES[at];
      drawGraph(scene, wide, one.graph);
      scene.say('look', one.first, one.rest);
      code.write(one.code);
    },
  });
  const pick = choicesFor('구조', CASES.map(({ name }) => name), (index) => {
    at = index;
    scene.redraw();
  });
  figure.querySelector('.lab__svg')!.before(pick.group);
  scene.begin();
  figure.append(code.node);
}
