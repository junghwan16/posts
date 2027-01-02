// DAGs as boxes, tasks as nodes, drawn on a stage. Columns run to the right, and downwards on a phone.
import { rect, type Stage } from './stage';

export type Node = { id: string; name: string; sub?: string; at: [number, number]; look?: 'task' | 'sensor' | 'good' | 'bad' | 'work' | 'faint'; press?: () => void; label?: string };
export type Group = { id: string; name: string; has: string[]; tone?: 'bad' | 'look' };
export type Edge = { from: string; to: string; kind: 'flow' | 'look' | 'lost' };
export type Graph = { cols: number; rows: number; nodes: Node[]; groups: Group[]; edges: Edge[] };

const NARROW = 560;
const SPACE = 42;
/** The more columns there are, the narrower the nodes, so an arrow always has room. */
const size = (wide: number, cols = 1, rows = 1) =>
  wide < NARROW ? { w: rows === 1 ? 128 : Math.min(92, (wide - 18 - (rows - 1) * 8) / rows), h: 42, pad: 9, top: rows === 1 ? 9 : 22, row: rows === 1 ? 82 : 92 } : { w: Math.min(124, (wide - 26 - (cols - 1) * SPACE) / cols), h: 46, pad: 13, top: 25, row: 92 };

export function graphHeight(wide: number, { cols, rows }: { cols: number; rows: number }) {
  const { h, pad, top, row } = size(wide, cols, rows);
  return top + pad + h + ((wide < NARROW ? cols : rows) - 1) * row + pad + 4;
}

export function drawGraph({ put, v }: Stage, wide: number, { cols, rows, nodes, groups, edges }: Graph) {
  const narrow = wide < NARROW;
  const { w, h, pad, top, row } = size(wide, cols, rows);
  const across = (narrow ? rows : cols) - 1;
  const room = wide - 2 * pad - w;
  const spot = ({ id, at: [col, line] }: Node) => {
    const [a, b] = narrow ? [line, col] : [col, line];
    return { x: v(`n-${id}:x`, pad + (across ? (a / across) * room : narrow ? 0 : room / 2)), y: v(`n-${id}:y`, top + pad + b * row) };
  };
  const spots = new Map(nodes.map((node) => [node.id, spot(node)]));

  for (const { id, name, has, tone } of groups) {
    const all = has.map((one) => spots.get(one)!).filter(Boolean);
    const [x0, y0] = [Math.min(...all.map(({ x }) => x)) - pad, Math.min(...all.map(({ y }) => y)) - top];
    const [x1, y1] = [Math.max(...all.map(({ x }) => x)) + w + pad, Math.max(...all.map(({ y }) => y)) + h + pad];
    put(`g-${id}`, 'rect', { class: tone === 'bad' ? 'w-bad' : 'tray', ...rect(x0, y0, x1 - x0, y1 - y0, 12) }, { layer: 0 });
    // A single column leaves room beside it, and the lines run down where a name above would be.
    const beside = narrow && rows === 1;
    put(`g-${id}-t`, 'text', { class: 'small dim halo on-tray', x: beside ? x1 + 10 : x0 + pad, y: y0 + (beside ? 20 : 16), style: beside ? 'stroke: none' : undefined }, { text: name, layer: 2 });
  }

  for (const { from, to, kind } of edges) {
    const [a, b] = [spots.get(from)!, spots.get(to)!];
    // Whoever looks reaches back, so its line starts at the sensor.
    const key = `e-${from}-${to}`;
    let d: string;
    let tip: [number, number, number];
    const back = kind === 'look';
    if (narrow) {
      const [x1, y1, x2, y2] = [a.x + w / 2, a.y + h + 1, b.x + w / 2, b.y - 1];
      const bend = Math.max((y2 - y1) / 2, 14);
      d = `M${x1} ${y1}C${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`;
      tip = back ? [x1, y1, -90] : [x2, y2, 90];
    } else if (Math.abs(a.x - b.x) < 2) {
      const [x1, y1, y2] = [a.x + w / 2, a.y + h + 1, b.y - 1];
      d = `M${x1} ${y1}L${x1} ${y2}`;
      tip = back ? [x1, y1, -90] : [x1, y2, 90];
    } else {
      const [x1, y1, x2, y2] = [a.x + w + 1, a.y + h / 2, b.x - 1, b.y + h / 2];
      const bend = Math.max((x2 - x1) / 2, 14);
      d = `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
      tip = back ? [x1, y1, 180] : [x2, y2, 0];
    }
    const look = kind === 'look' ? ' look' : kind === 'lost' ? ' bad' : '';
    put(key, 'path', { class: `line${look}`, d }, { layer: 1 });
    put(`${key}-tip`, 'path', { class: kind === 'look' ? 'f-look' : kind === 'lost' ? 'f-bad' : 'soft', d: 'M1 0L-7 -4.5L-7 4.5Z', transform: `translate(${tip[0]} ${tip[1]}) rotate(${tip[2]})` }, { layer: 1 });
  }

  for (const { id, name, sub, look = 'task', press, label } of nodes) {
    const { x, y } = spots.get(id)!;
    const fill = { task: 'paper', sensor: 'paper', good: 'paper', bad: 'paper', work: 'paper', faint: 'paper' }[look];
    put(`n-${id}`, 'rect', { class: fill, ...rect(x, y, w, h, 9) }, { layer: 2 });
    const wash = { sensor: 'w-look', good: 'w-good', bad: 'w-bad', work: 'w-look' }[look as string];
    if (wash) put(`n-${id}-w`, 'rect', { class: wash, ...rect(x, y, w, h, 9) }, { layer: 2 });
    const tone = look === 'sensor' || look === 'work' ? ' look' : look === 'good' ? ' good' : look === 'bad' ? ' bad' : look === 'faint' ? ' dim' : '';
    put(`n-${id}-t`, 'text', { class: `mid bold${narrow ? ' small' : ''}${look === 'sensor' ? ' look' : ''}`, x: x + w / 2, y: y + (sub ? h / 2 - 3 : h / 2 + 4.5) }, { text: name, layer: 2 });
    if (sub) put(`n-${id}-s`, 'text', { class: `mid small${tone || ' dim'}`, x: x + w / 2, y: y + h / 2 + 13 }, { text: sub, layer: 2 });
    if (press) put(`n-${id}-hit`, 'rect', { class: 'hit', ...rect(x - 2, y - 2, w + 4, h + 4, 10) }, { layer: 3, press, label: label ?? name });
  }
  return { spots, w, h };
}
