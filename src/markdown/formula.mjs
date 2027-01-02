/**
 * Small sums for ```try blocks: "max(2, ceil(limit))" becomes ["max", 2, ["ceil", "limit"]]. Written out at build
 * time, so a post with a mistake in it fails to build, and the page only has to work the lists out (run below).
 */
import { FUNCTIONS } from '../scripts/formula.mjs';

const LEVELS = [['||'], ['&&'], ['==', '!=', '<=', '>=', '<', '>'], ['+', '-'], ['*', '/']];
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z]\w*)|(\|\||&&|[=!<>]=|[-+*/<>(),]))/y;

export function parse(text, names) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  for (const source = text.trimEnd(); TOKEN.lastIndex < source.length; ) {
    const match = TOKEN.exec(source);
    if (!match) throw new Error(`읽을 수 없는 식입니다: ${text}`);
    tokens.push(match);
  }
  let at = 0;
  const peek = (sign) => tokens[at]?.[3] === sign;
  const expect = (sign) => {
    if (!peek(sign)) throw new Error(`식에 "${sign}"가 없습니다: ${text}`);
    at += 1;
  };

  function value() {
    const [, number, name, sign] = tokens[at++] ?? [];
    if (number) return Number(number);
    if (sign === '(') {
      const inside = level(0);
      expect(')');
      return inside;
    }
    if (!name) throw new Error(`읽을 수 없는 식입니다: ${text}`);
    if (!peek('(')) {
      if (!names.includes(name)) throw new Error(`"${name}"을 앞에서 정하지 않았습니다: ${text}`);
      return name;
    }
    if (!/^[a-z]/.test(name) || !Object.hasOwn(FUNCTIONS, name)) throw new Error(`쓸 수 없는 함수입니다: ${name}`);
    const inputs = [];
    do {
      at += 1;
      inputs.push(level(0));
    } while (peek(','));
    expect(')');
    return [name, ...inputs];
  }
  function level(depth) {
    if (depth === LEVELS.length) return value();
    let left = level(depth + 1);
    while (LEVELS[depth].includes(tokens[at]?.[3])) {
      const sign = tokens[at++][3];
      left = [sign, left, level(depth + 1)];
    }
    return left;
  }

  const sum = level(0);
  if (at < tokens.length) throw new Error(`읽을 수 없는 식입니다: ${text}`);
  return sum;
}

/** "빼면 {lib}에서" becomes ["빼면 ", sum, "에서"]. Every second part is a sum. */
export const parseWords = (text, names) => text.split(/\{([^}]+)\}/).map((part, index) => (index % 2 ? parse(part, names) : part));
