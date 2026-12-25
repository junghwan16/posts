import { make, sliderFor } from './controls';

type Series = { name: string; points: [number, number][] };

/** Point at the picture, drag the slider or use the arrow keys: all move to the nearest point. */
export function chart(figure: HTMLElement) {
  const { x = '', xunit = '', y = '', yunit = '', top = '1' } = figure.dataset;
  const series: Series[] = JSON.parse(figure.dataset.points ?? '[]');
  const places = series[0].points.map(([at]) => at);
  const [first, last] = [places[0], places[places.length - 1]];
  const plot = figure.querySelector<HTMLElement>('.chart__plot')!;
  const cut = make('span', 'chart__cut');
  const dots = series.map((_, index) => make('span', `chart__dot${index ? ' chart__dot--other' : ''}`));
  plot.append(cut, ...dots);
  const { slider, time, range } = sliderFor(x, places.length - 1, 1, 0);

  function draw(index: number) {
    range.value = String(index);
    const left = `${((places[index] - first) / (last - first)) * 100}%`;
    cut.style.left = left;
    const values = series.map(({ name, points }, at) => {
      const value = points[index][1];
      dots[at].style.left = left;
      dots[at].style.top = `${100 - (value / Number(top)) * 100}%`;
      return `${series.length > 1 ? name : y} ${value.toLocaleString('ko')}${yunit}`;
    });
    time.textContent = `${places[index]}${xunit}, ${values.join(', ')}`;
    range.setAttribute('aria-valuetext', time.textContent);
  }

  const point = (event: PointerEvent) => {
    const box = plot.getBoundingClientRect();
    if (box.width === 0) return;
    const at = first + ((event.clientX - box.left) / box.width) * (last - first);
    const near = places.reduce((best, place, index) => (Math.abs(place - at) < Math.abs(places[best] - at) ? index : best), 0);
    draw(near);
  };
  plot.addEventListener('pointermove', point);
  plot.addEventListener('pointerdown', point);
  range.addEventListener('input', () => draw(Number(range.value)));
  figure.querySelector('.chart')!.before(slider);
  draw(0);
}
