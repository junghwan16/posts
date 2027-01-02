// Works out the sums of a ```try block. They are read by src/markdown/formula.mjs when the site is built.

export const FUNCTIONS = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '<': (a, b) => a < b,
  '>': (a, b) => a > b,
  '<=': (a, b) => a <= b,
  '>=': (a, b) => a >= b,
  '&&': (a, b) => a && b,
  '||': (a, b) => a || b,
  min: Math.min,
  max: Math.max,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
};

/** @returns {any} A number, or true or false */
export const run = (sum, values) =>
  typeof sum === 'number' ? sum : typeof sum === 'string' ? values[sum] : FUNCTIONS[sum[0]](...sum.slice(1).map((part) => run(part, values)));

/** One decimal at most: 83.3, but 50. */
export const digits = (value) => (+value.toFixed(1)).toLocaleString('ko');

export const words = (parts, values) => parts.map((part, index) => (index % 2 ? digits(run(part, values)) : part)).join('');

/** The inputs, and everything that follows from them. */
export const fill = (given, sums) => sums.reduce((values, [name, sum]) => ({ ...values, [name]: run(sum, values) }), given);

/** How much of the line a bar takes, in percent. */
export const share = (sum, whole, values) => Math.min(Math.max((run(sum, values) / run(whole, values)) * 100, 0), 100);

/** The first line whose condition holds. */
export const fits = (notes, values) => notes.findIndex(([when]) => when === null || run(when, values));

/** Shows that much of a bar. Something small still shows as a dot. */
export const cutTo = (part) => `inset(0 ${part > 0 ? `min(${Number((100 - part).toFixed(2))}%, 100% - 0.25rem)` : '100%'} 0 0 round 1rem)`;
