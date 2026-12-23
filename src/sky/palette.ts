type Rgb = [number, number, number];

const hex = (color: string) =>
  [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255) as Rgb;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// Hour, then the colors at the top, middle and horizon of the sky, the far hill and the near hill.
const STOPS: [number, ...string[]][] = [
  [0, '#18234f', '#27407f', '#5566ad', '#1f4650', '#17353a'],
  [4.6, '#1b2755', '#33488a', '#6b70b4', '#234a54', '#18383d'],
  [5.8, '#3a3f7d', '#8a74ad', '#f0a390', '#3f6a68', '#2c4f50'],
  [7, '#b4d2ea', '#f0dcc4', '#ffcf96', '#86b088', '#5f8f74'],
  [9.5, '#a9d4f0', '#c9e6f4', '#f3f0dc', '#93c385', '#6ba676'],
  [15.5, '#a5d0ee', '#cfe6ee', '#f8ecca', '#95bd7c', '#6c9f6c'],
  [17.2, '#a9bfe0', '#f4cf9e', '#fbad72', '#a49a62', '#6f8058'],
  [18.4, '#54478a', '#c9668f', '#ffa562', '#6b5f6a', '#454a58'],
  [19.6, '#212b60', '#46478c', '#a0679f', '#2b4a58', '#1d3840'],
  [21, '#18234f', '#27407f', '#5566ad', '#1f4650', '#17353a'],
  [24, '#18234f', '#27407f', '#5566ad', '#1f4650', '#17353a'],
];

export function skyAt(hour: number) {
  const next = Math.max(1, STOPS.findIndex(([h]) => h >= hour));
  const [fromHour, ...from] = STOPS[next - 1];
  const [toHour, ...to] = STOPS[next];
  const t = (hour - fromHour) / (toHour - fromHour);
  const [top, mid, low, hillA, hillB] = from.map((color, i) => {
    const end = hex(to[i]);
    return hex(color).map((v, k) => lerp(v, end[k], t)) as Rgb;
  });
  return {
    top, mid, low, hillA, hillB,
    night: Math.max(ramp(18.3, 19.8, hour), 1 - ramp(4.4, 5.9, hour)),
    sun: ramp(5.6, 6.4, hour) * (1 - ramp(18.2, 18.9, hour)),
    cloud: ramp(6, 8, hour) * (1 - ramp(17.4, 18.8, hour)),
  };
}

/** The top of the sky as it ends up on screen, and the header color that reads better on it. */
export function headerColors({ top, night }: ReturnType<typeof skyAt>, dark: boolean) {
  const shown = top.map((v) => v * 0.97 * (dark ? lerp(0.7, 0.94, night) : 1));
  const [r, g, b] = shown.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return {
    background: `rgb(${shown.map((v) => Math.round(v * 255)).join(' ')})`,
    // 0.0556 is the luminance of #111 plus 0.05, as in the WCAG contrast formula.
    text: (luminance + 0.05) / 0.0556 > 1.05 / (luminance + 0.05) ? '#111111' : '#ffffff',
  };
}
