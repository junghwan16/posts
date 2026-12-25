import { SOFT, SPRING, button, draw as shape, make, onResize, play, status, still, swap } from './controls';

type State = '대기' | '실행 중' | '성공' | '실패' | '앞에서 막힘';
type Task = {
  name: string;
  next: string[];
  before: string[];
  node: HTMLButtonElement;
  icon: SVGPathElement;
  word: HTMLElement;
  count: HTMLElement;
  look: string;
  state: State;
  ran: number;
};
type Edge = { from: Task; to: Task; base: SVGPathElement; flow: SVGPathElement; on: boolean };

const LOOKS: Record<State, string> = { 대기: 'wait', '실행 중': 'work', 성공: 'done', 실패: 'lost', '앞에서 막힘': 'held' };
const ICONS: Record<string, string> = { wait: '', plan: 'M8 4.6v4.2M8 11.3v.1', work: 'M8 1.8a6.2 6.2 0 0 1 6.2 6.2', done: 'M4.8 8.3 7.2 10.7l4.2-5', lost: 'M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8', held: 'M5 8h6' };

/** Runs the tasks in order. Press a task to make it fail, then run only what failed or was held back. */
export function flow(figure: HTMLElement) {
  const list = figure.querySelector<HTMLElement>('.flow')!;
  const items = Array.from(figure.querySelectorAll<HTMLElement>('.task'));
  const names = items.map((item) => item.dataset.task!);
  const nexts = items.map((item) => item.dataset.next!.split(',').filter(Boolean));
  const failing = new Set([figure.dataset.fails].filter((name): name is string => Boolean(name)));
  const said = make('p', 'flow__said');
  const spoken = status();
  let run = 0;

  const tasks: Task[] = items.map((item, index) => {
    const node = button('task__box', '');
    const word = make('span', 'task__state');
    const count = make('span', 'task__count');
    const icon = shape('path', { fill: 'none' });
    const picture = shape('svg', { viewBox: '0 0 16 16', class: 'task__icon', 'aria-hidden': 'true' });
    picture.append(shape('circle', { cx: '8', cy: '8', r: '6.2', fill: 'none' }), icon);
    const words = make('span', 'task__words');
    words.append(item.querySelector('code')!, word);
    const inside = make('span', 'task__in');
    inside.append(picture, words, count);
    node.append(inside);
    item.replaceChildren(node);
    const task: Task = { name: names[index], next: nexts[index], before: names.filter((_, at) => nexts[at].includes(names[index])), node, icon, word, count, look: '', state: '대기', ran: 0 };
    node.addEventListener('click', () => {
      if (run) return;
      if (failing.has(task.name)) failing.delete(task.name);
      else failing.add(task.name);
      reset();
      play(node, { scale: [0.96, 1] }, { ...SPRING, bounce: 0.5 });
    });
    return task;
  });
  const find = (name: string) => tasks.find((task) => task.name === name)!;

  const all = button('visual__act visual__act--main', '실행');
  const again = button('visual__act', '실패한 것부터 다시 돌리기');
  const bar = make('div', 'visual__acts');
  bar.append(all, again);

  const lines = shape('svg', { class: 'flow__lines', 'aria-hidden': 'true' });
  const edges: Edge[] = tasks.flatMap((from) =>
    from.next.map((name) => {
      const [base, flow] = [shape('path', { fill: 'none' }), shape('path', { class: 'flow__done', fill: 'none' })];
      lines.append(base, flow);
      return { from, to: find(name), base, flow, on: false };
    })
  );
  list.prepend(lines);

  function draw() {
    for (const task of tasks) {
      const { name, node, icon, word, count, state, ran } = task;
      const planned = state === '대기' && ran === 0 && failing.has(name);
      const look = planned ? 'plan' : LOOKS[state];
      if (look !== task.look) {
        task.look = look;
        node.dataset.look = look;
        icon.setAttribute('d', ICONS[look]);
        if (look === 'done' || look === 'lost') play(icon, { pathLength: [0, 1] }, { duration: 0.3, ease: 'easeOut' });
        // The spinning is done by the styles, and needs the whole line.
        else icon.removeAttribute('stroke-dasharray');
        if (look === 'lost') play(node, { x: [0, -6, 5, -3, 0] }, { duration: 0.34 });
        if (look === 'work') play(node, { scale: [0.97, 1] }, SPRING);
      }
      swap(word, planned ? '실패할 예정' : state);
      const times = ran ? `${ran}번` : '';
      if (count.textContent !== times) {
        count.textContent = times;
        if (times) play(count, { scale: [1.5, 1], opacity: [0, 1] }, SPRING);
      }
      node.setAttribute('aria-label', `${name}, ${planned ? '실패할 예정' : state}${ran ? `, ${ran}번 돎` : ''}. 누르면 ${failing.has(name) ? '성공하게' : '실패하게'} 바꾼다`);
      node.setAttribute('aria-disabled', String(run !== 0));
    }
    for (const edge of edges) {
      const on = edge.from.state === '성공';
      if (on === edge.on) continue;
      edge.on = on;
      edge.flow.style.opacity = on ? '1' : '0';
      if (on) play(edge.flow, { pathLength: [0, 1] }, { duration: 0.42, ease: 'easeInOut' });
    }
    const stuck = tasks.some(({ state }) => state === '실패');
    all.setAttribute('aria-disabled', String(run !== 0));
    again.setAttribute('aria-disabled', String(run !== 0 || !stuck));
  }

  function say(text: string, speak = true) {
    swap(said, text);
    if (speak) spoken.textContent = text;
  }

  function reset() {
    for (const task of tasks) Object.assign(task, { state: '대기', ran: 0 });
    say(failing.size ? `실패할 태스크: ${[...failing].join(', ')}. 태스크를 누르면 바꿀 수 있다.` : '모두 성공할 예정이다. 태스크를 누르면 실패하게 바꿀 수 있다.', false);
    draw();
  }

  const pause = (time: number) => new Promise((resolve) => window.setTimeout(resolve, still.matches ? 0 : time));

  async function go(left: Task[], fails: Set<string>) {
    run += 1;
    for (const task of left) task.state = '대기';
    say(`${left.map(({ name }) => name).join(', ')} 순서로 돈다.`);
    while (left.length) {
      const ready = left.filter(({ before }) => before.every((name) => !left.includes(find(name))));
      const held = ready.filter(({ before }) => before.some((name) => find(name).state !== '성공'));
      const working = ready.filter((task) => !held.includes(task));
      for (const task of held) task.state = '앞에서 막힘';
      draw();
      // Wait until the line has reached the next task.
      if (working.some(({ before }) => before.length)) await pause(320);
      for (const task of working) Object.assign(task, { state: '실행 중', ran: task.ran + 1 });
      draw();
      // Tasks side by side do not end at the very same moment.
      await Promise.all(
        working.map(async (task, index) => {
          await pause(760 + index * 260);
          task.state = fails.has(task.name) ? '실패' : '성공';
          draw();
        })
      );
      left = left.filter((task) => !ready.includes(task));
    }
    run = 0;
    const of = (state: State) => tasks.filter((task) => task.state === state).map(({ name }) => name);
    const [lost, stopped, done] = [of('실패'), of('앞에서 막힘'), of('성공')];
    say(
      lost.length
        ? `실패: ${lost.join(', ')}.${stopped.length ? ` 앞에서 막힘: ${stopped.join(', ')}.` : ''} ${done.length ? `이미 끝난 ${done.join(', ')}는 다시 돌리지 않아도 된다.` : '처음부터 다시 돌려야 한다.'}`
        : `모두 성공했다. ${tasks.map(({ name, ran }) => `${name} ${ran}번`).join(', ')}.`
    );
    draw();
    if (lost.length) play(again, { scale: [1, 1.05, 1] }, { duration: 0.45 });
  }

  all.addEventListener('click', () => {
    if (run) return;
    reset();
    void go([...tasks], failing);
  });
  again.addEventListener('click', () => {
    const left = tasks.filter(({ state }) => state === '실패' || state === '앞에서 막힘');
    // What went wrong has been put right by now.
    if (!run && left.some(({ state }) => state === '실패')) void go(left, new Set());
  });

  /** Measured without transforms, so a shaking box does not bend its lines. */
  const boxOf = (node: HTMLElement) => {
    let [x, y] = [0, 0];
    for (let one: HTMLElement | null = node; one && one !== list; one = one.offsetParent as HTMLElement | null) {
      x += one.offsetLeft;
      y += one.offsetTop;
    }
    return { left: x, top: y, right: x + node.offsetWidth, bottom: y + node.offsetHeight, middle: x + node.offsetWidth / 2, center: y + node.offsetHeight / 2 };
  };
  const connect = () => {
    if (!list.offsetWidth) return;
    lines.setAttribute('viewBox', `0 0 ${list.offsetWidth} ${list.offsetHeight}`);
    for (const { from, to, base, flow } of edges) {
      const [a, b] = [boxOf(from.node), boxOf(to.node)];
      const down = b.top >= a.bottom;
      const [x1, y1, x2, y2] = down ? [a.middle, a.bottom, b.middle, b.top] : [a.right, a.center, b.left, b.center];
      const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
      const d = `M${x1} ${y1} C${down ? `${x1} ${my} ${x2} ${my}` : `${mx} ${y1} ${mx} ${y2}`} ${x2} ${y2}`;
      for (const path of [base, flow]) path.setAttribute('d', d);
    }
  };
  figure.append(bar, said, spoken);
  reset();
  connect();
  onResize([list, ...tasks.map(({ node }) => node)], connect);
}
