const clamp = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const between = (from: number, to: number, x: number) => (x >= from && x < to ? 1 : 0);

const REST_AT_HOME = 7;
const REST_AWAY = 9;
const SPEED = 27; // px per second

/**
 * A day on the hill. Smoke rises at breakfast, the flock goes out with its shepherd and dog while
 * someone rides to the village and back, everyone comes home at sunset, and at night the sheep
 * sleep while someone watches the stars. The lamp goes out at midnight.
 */
export function storyAt(hour: number, time: number, width: number, still: boolean) {
  const house = width < 700 ? width * 0.2 : width / 2 - 300;
  const wide = width < 700 ? 1 : 1.45;

  // The rider goes from the house to behind the near hill and back.
  const distance = width < 700 ? width * 0.72 : 640;
  const leg = distance / SPEED;
  const cycle = REST_AT_HOME + leg + REST_AWAY + leg;
  // Starts a moment before setting off, so a first visit sees it soon.
  const t = (time + REST_AT_HOME - 3) % cycle;
  let gone = 0;
  let direction = 1;
  if (t > REST_AT_HOME + leg + REST_AWAY) {
    gone = 1 - (t - REST_AT_HOME - leg - REST_AWAY) / leg;
    direction = -1;
  } else if (t > REST_AT_HOME) {
    gone = Math.min(1, (t - REST_AT_HOME) / leg);
  }
  if (still) gone = 0.45;
  const riding = between(7, 19.5, hour) && gone > 0 && gone < 1 ? 1 : 0;

  const out = ramp(6.5, 8, hour) * (1 - ramp(17.3, 19, hour));
  return {
    house,
    /** x, direction, visibility */
    ride: [house + 6 + distance * gone, direction, riding],
    /** center x, spacing, how far asleep */
    flock: [house + lerp(-34, 62, out) * wide, lerp(15, 25, out) * wide, 1 - ramp(6, 6.6, hour) * (1 - ramp(19, 19.6, hour))],
    /** shepherd, someone watching the stars */
    folk: [between(6.6, 19, hour), between(19.8, 24, hour)],
    /** lamp, chimney smoke */
    home: [
      Math.max(ramp(17.6, 18.6, hour), ramp(5, 5.4, hour) * (1 - ramp(7, 7.8, hour))),
      Math.max(
        ramp(5.4, 6, hour) * (1 - ramp(8.5, 9, hour)),
        ramp(11.3, 11.8, hour) * (1 - ramp(12.8, 13.3, hour)),
        ramp(17.3, 18, hour) * (1 - ramp(22, 23, hour))
      ),
    ],
  };
}
