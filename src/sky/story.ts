const clamp = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};
/** 1 from `from` to `to`, easing in and out over `ease` hours outside. */
const during = (from: number, to: number, x: number, ease = 0.4) =>
  ramp(from - ease, from, x) * (1 - ramp(to, to + ease, x));
const flag = (on: boolean) => (on ? 1 : 0);

/** Position of a bicycle going between the house and the village, resting at both ends. */
function ride(time: number, from: number, to: number, speed: number, rest: number) {
  const leg = Math.abs(to - from) / speed;
  const t = time % (2 * (leg + rest));
  const back = t >= leg + rest;
  const done = (back ? t - leg - rest : t) / leg;
  const share = clamp(back ? 1 - done : done);
  return [lerp(from, to, share), Math.sign(to - from) * (back ? -1 : 1), flag(done > 0.01 && done < 0.99)];
}

/**
 * A day in the valley. Smoke rises at breakfast, the flock goes out with its shepherd and dog,
 * bicycles go between the house and the village, a child flies a kite and a balloon drifts over.
 * Everyone comes home at sunset and the windows light up one by one. At night the sheep sleep,
 * the last train passes and someone watches the stars. The lamps go out before midnight.
 */
export function storyAt(hour: number, time: number, width: number, height: number, still: boolean) {
  const phone = width < 700;
  const scale = phone ? 1.02 : 1.32;
  const house = phone ? width * 0.19 : Math.max(width * 0.2, width / 2 - 520);
  const village = phone ? width * 0.8 : Math.min(width * 0.78, width / 2 + 470);
  const out = ramp(6.5, 8, hour) * (1 - ramp(17.3, 19, hour));

  const speed = phone ? 36 : 58;
  const cycling = hour >= 6.8 && hour < 20;
  const a = ride(still ? 4 : time + 0.6, house + 5, village - 5, speed, 4);
  const b = ride(still ? 5 : time + 6, village - 5, house + 5, speed * 0.78, 6);
  a[2] *= flag(cycling);
  b[2] *= flag(cycling && hour > 7.5);

  // The train passes every 24 seconds, hidden by a hill at either end.
  const train = still ? 0.45 : (time % 24) / 13;
  const flight = still ? 0.62 : (time / 80 + 0.18) % 1;
  const flock = still ? 0.55 : (time % 19) / 12;

  return {
    scale,
    place: [house, village],
    spread: phone ? 0.55 : 1.32,
    rideA: a,
    rideB: b,
    /** center x, spacing, how far asleep */
    flock: [
      house + lerp(phone ? 4 : -30, phone ? 58 : 105, out),
      lerp(phone ? 11 : 24, phone ? 16 : 33, out),
      1 - ramp(6, 6.6, hour) * (1 - ramp(19, 19.6, hour)),
    ],
    /** shepherd, child with a kite, someone watching the stars */
    folk: [flag(hour >= 6.6 && hour < 19), flag(hour >= 9 && hour < 18), flag(hour >= 19.8)],
    /** the house, then the three of the village */
    lamps: [
      Math.max(during(18, 23.6, hour), during(5.2, 7, hour)),
      Math.max(during(18.5, 22, hour), during(6, 7.2, hour)),
      Math.max(during(18.2, 22.8, hour), during(5.6, 7, hour)),
      during(18.9, 23.1, hour),
    ],
    smoke: [
      Math.max(during(5.8, 8.6, hour), during(11.6, 13, hour), during(17.6, 22.4, hour)),
      Math.max(during(6.4, 9, hour), during(12, 13.4, hour), during(18, 21.5, hour)),
    ],
    train: [lerp(width * 0.16, width * 0.88 + 80, train), flag(train < 1 && (hour < 1 || hour > 5))],
    balloon: [lerp(-60, width + 60, flight), height * (0.35 + 0.035 * Math.sin(time * 0.35)), during(8.5, 17.6, hour)],
    birds: [
      lerp(-60, width + 160, flock),
      height * (0.3 + 0.05 * Math.sin(flock * 5)),
      flag(flock < 1 && hour > 5.8 && hour < 19),
    ],
  };
}
