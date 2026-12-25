import { button, make, status, still } from './controls';

type State = '대기' | '실행 중' | '성공' | '실패' | '앞에서 막힘';
type Task = { name: string; next: string[]; before: string[]; node: HTMLElement; word: HTMLElement; count: HTMLElement; state: State; ran: number };

const LOOKS: Record<State, string> = { 대기: 'wait', '실행 중': 'work', 성공: 'done', 실패: 'lost', '앞에서 막힘': 'held' };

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
    const label = item.querySelector('code')!;
    const inside = make('span', 'task__in');
    inside.append(label, word, count);
    node.append(inside);
    item.replaceChildren(node);
    const task: Task = { name: names[index], next: nexts[index], before: names.filter((_, at) => nexts[at].includes(names[index])), node, word, count, state: '대기', ran: 0 };
    node.addEventListener('click', () => {
      if (run) return;
      if (failing.has(task.name)) failing.delete(task.name);
      else failing.add(task.name);
      reset();
    });
    return task;
  });
  const find = (name: string) => tasks.find((task) => task.name === name)!;

  const all = button('visual__act', '실행');
  const again = button('visual__act', '실패한 것부터 다시 돌리기');
  const bar = make('div', 'visual__acts');
  bar.append(all, again);

  function draw() {
    for (const { name, node, word, count, state, ran } of tasks) {
      const planned = state === '대기' && ran === 0 && failing.has(name);
      node.dataset.look = planned ? 'lost' : LOOKS[state];
      word.textContent = planned ? '실패할 예정' : state;
      count.textContent = ran ? `${ran}번 돎` : '';
      node.setAttribute('aria-label', `${name}, ${word.textContent}${ran ? `, ${ran}번 돎` : ''}. 누르면 ${failing.has(name) ? '성공하게' : '실패하게'} 바꾼다`);
      node.setAttribute('aria-disabled', String(run !== 0));
    }
    const stuck = tasks.some(({ state }) => state === '실패');
    all.setAttribute('aria-disabled', String(run !== 0));
    again.setAttribute('aria-disabled', String(run !== 0 || !stuck));
  }

  function say(text: string, speak = true) {
    said.textContent = text;
    if (speak) spoken.textContent = text;
  }

  function reset() {
    for (const task of tasks) Object.assign(task, { state: '대기', ran: 0 });
    say(failing.size ? `실패할 태스크: ${[...failing].join(', ')}. 태스크를 누르면 바꿀 수 있다.` : '모두 성공할 예정이다. 태스크를 누르면 실패하게 바꿀 수 있다.', false);
    draw();
  }

  const pause = () => new Promise((resolve) => window.setTimeout(resolve, still.matches ? 0 : 650));

  async function go(left: Task[], fails: Set<string>) {
    run += 1;
    for (const task of left) task.state = '대기';
    say(`${left.map(({ name }) => name).join(', ')} 순서로 돈다.`);
    while (left.length) {
      const ready = left.filter(({ before }) => before.every((name) => !left.includes(find(name))));
      const held = ready.filter(({ before }) => before.some((name) => find(name).state !== '성공'));
      const working = ready.filter((task) => !held.includes(task));
      for (const task of held) task.state = '앞에서 막힘';
      for (const task of working) Object.assign(task, { state: '실행 중', ran: task.ran + 1 });
      draw();
      if (working.length) await pause();
      for (const task of working) task.state = fails.has(task.name) ? '실패' : '성공';
      left = left.filter((task) => !ready.includes(task));
      draw();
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

  // Lines between the tasks, measured on the page.
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  lines.setAttribute('class', 'flow__lines');
  lines.setAttribute('aria-hidden', 'true');
  list.prepend(lines);
  const connect = () => {
    const box = list.getBoundingClientRect();
    if (!box.width) return;
    const paths = tasks.flatMap((task) =>
      task.next.map((name) => {
        const [a, b] = [task.node.getBoundingClientRect(), find(name).node.getBoundingClientRect()];
        const down = b.top >= a.bottom;
        const [x1, y1] = down ? [a.left + a.width / 2, a.bottom] : [a.right, a.top + a.height / 2];
        const [x2, y2] = down ? [b.left + b.width / 2, b.top] : [b.left, b.top + b.height / 2];
        const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
        const bend = down ? `${x1} ${my} ${x2} ${my}` : `${mx} ${y1} ${mx} ${y2}`;
        return { d: `M${x1} ${y1} C${bend} ${x2} ${y2}` };
      })
    );
    lines.setAttribute('viewBox', `${box.left} ${box.top} ${box.width} ${box.height}`);
    lines.replaceChildren(
      ...paths.map(({ d }) => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill', 'none');
        return path;
      })
    );
  };
  figure.append(bar, said, spoken);
  figure.classList.add('is-live');
  reset();
  connect();
  if ('ResizeObserver' in window) {
    // The boxes grow with their words, and the lines have to follow.
    const seen = new ResizeObserver(connect);
    for (const node of [list, ...tasks.map((task) => task.node)]) seen.observe(node);
  }
}
