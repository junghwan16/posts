import { clamp, make, play, scrubFor, seen } from './controls';

type Series = { name: string; points: [number, number][] };

/** Drag along the picture. The dots ride on the lines, and the words give the nearest point. */
export function chart(figure: HTMLElement) {
  const { x = '', xunit = '', y = '', yunit = '', top = '1' } = figure.dataset;
  const series: Series[] = JSON.parse(figure.dataset.points ?? '[]');
  const places = series[0].points.map(([at]) => at);
  const [first, last] = [places[0], places[places.length - 1]];
  const plot = figure.querySelector<HTMLElement>('.chart__plot')!;
  const picture = plot.querySelector('svg')!;
  // The same picture once more, darker, as far as the handle has come.
  const past = picture.cloneNode(true) as SVGElement;
  past.setAttribute('class', 'chart__past');
  picture.after(past);
  const cut = make('span', 'chart__cut');
  const dots = series.map((_, index) => make('span', `chart__dot${index ? ' chart__dot--other' : ''}`));
  plot.append(cut, ...dots);

  /** Between two points, on the line that joins them. */
  const heightAt = (points: [number, number][], at: number) => {
    const after = clamp(points.findIndex(([place]) => place >= at), 1, points.length - 1);
    const [[x1, y1], [x2, y2]] = [points[after - 1], points[after]];
    return y1 + ((y2 - y1) * (at - x1)) / (x2 - x1);
  };
  const near = (at: number) => places.reduce((best, place, index) => (Math.abs(place - at) < Math.abs(places[best] - at) ? index : best), 0);
  const wordsAt = (index: number) => {
    const values = series.map(({ name, points }) => `${series.length > 1 ? `${name} ` : ''}${points[index][1].toLocaleString('ko')}${yunit}`);
    return `${places[index]}${xunit}, ${values.join(', ')}`;
  };

  // Steps are the points themselves when they are evenly apart, and a hundredth of the way otherwise.
  const gap = places[1] - places[0];
  const even = places.every((place, index) => index === 0 || Math.abs(place - places[index - 1] - gap) < 1e-9);
  scrubFor({
    name: x,
    max: last - first,
    step: even ? gap : (last - first) / 100,
    value: 0,
    frame: figure.querySelector<HTMLElement>('.chart')!,
    track: plot,
    line: false,
    move(at) {
      const left = (at / (last - first)) * 100;
      cut.style.left = `${left}%`;
      past.style.clipPath = `inset(-10px ${100 - left}% -10px -10px)`;
      dots.forEach((dot, index) => {
        dot.style.left = `${left}%`;
        dot.style.top = `${100 - (heightAt(series[index].points, first + at) / Number(top)) * 100}%`;
      });
      return wordsAt(near(first + at));
    },
    settle: (at) => `${y} ${wordsAt(near(first + at))}`,
  });
  seen(plot, () => play(picture, { clipPath: ['inset(-10px 100% -10px -10px)', 'inset(-10px -10px -10px -10px)'] }, { duration: 0.9, ease: 'easeInOut' }));
}
