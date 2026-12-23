import { broken } from './broken.mjs';

/**
 * ```steps and ```timeline blocks, drawn as plain HTML at build time. src/scripts/visuals.ts
 * only adds the controls, so without JavaScript a block still reads from top to bottom.
 *
 * ```steps 제목                       ```timeline 제목
 * # 장면 하나                          길이: 16초
 * 메시지: 100 처리 중, 101 대기          손잡이: 죽는 순간, 6
 * 브로커에 커밋: 100                    # 받자마자 저장
 * 이 장면을 설명하는 글.                 0-8 100 처리
 *                                    5 101 커밋
 * # 장면 둘                            > 0-5 다시 받음: 100부터 다시 받는다.
 * …                                  > 5-16 놓침: 100을 건너뛴다.
 * ```                                ```
 */

const STATES = { 대기: 'wait', '처리 중': 'work', 끝: 'done', 멈춤: 'stop', 놓침: 'lost' };
const RESULTS = { 놓침: 'lost', 중복: 'again' };

const escape = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const inline = (text) => escape(text).replace(/`([^`]+)`/g, '<code>$1</code>');

/** The lines before the first "# …", and one part for each. */
function split(source) {
  const [head, ...parts] = `\n${source.trim()}`.split(/\n# +/);
  const lines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);
  return {
    head: lines(head),
    parts: parts.map((part) => {
      const [title, ...rest] = lines(part);
      return { title, lines: rest };
    }),
  };
}

function figure(kind, title, body, data = {}) {
  const attributes = Object.entries(data).map(([name, value]) => ` data-${name}="${escape(value)}"`);
  return `<figure class="visual visual--${kind}" data-visual="${kind}" role="group" aria-label="${escape(title)}"${attributes.join('')}><div class="visual__head"><p class="visual__title">${inline(title)}</p></div>${body}</figure>`;
}

const stateOf = (item) => Object.keys(STATES).find((state) => item.endsWith(` ${state}`));

/** "100 처리 중, 101 대기" becomes a row of pieces. Anything else stays a value, and a last "!" warns. */
function box({ name, value }, before) {
  const changed = before && before.find((old) => old.name === name)?.value !== value ? ' is-changed' : '';
  const items = value.split(', ');
  if (items.every(stateOf)) {
    const pieces = items.map((item) => {
      const state = stateOf(item);
      const label = item.slice(0, -state.length - 1);
      return `<span class="piece piece--${STATES[state]}"><span class="piece__label">${escape(label)}</span> <span>${state}</span></span>`;
    });
    return `<div class="box box--wide"><dt>${escape(name)}</dt><dd class="pieces">${pieces.join(' ')}</dd></div>`;
  }
  const warns = value.endsWith(' !');
  const text = warns ? value.slice(0, -2) : value;
  return `<div class="box"><dt>${escape(name)}</dt><dd><span class="value${warns ? ' value--lost' : ''}${changed}">${inline(text)}</span></dd></div>`;
}

function steps(source, title) {
  const { head, parts } = split(source);
  if (head.length > 0) throw new Error(`첫 "# 장면" 앞에 쓸 수 없는 줄입니다: ${head[0]}`);
  if (parts.length < 2) throw new Error('"# 장면"이 둘 이상 필요합니다.');

  const scenes = parts.map(({ title: name, lines }) => {
    const rest = [...lines];
    const values = [];
    for (let match; (match = rest[0]?.match(/^([^:.]{1,24}): (.+)$/)); rest.shift()) {
      values.push({ name: match[1], value: match[2] });
    }
    return { name, values, text: rest.join(' ') };
  });
  const items = scenes.map(({ name, values, text }, index) => {
    const boxes = values.map((value) => box(value, scenes[index - 1]?.values)).join('');
    return `<li class="scene"><p class="scene__title"><span class="scene__number">${index + 1}</span> ${inline(name)}</p>${
      boxes && `<dl class="boxes">${boxes}</dl>`
    }${text && `<p class="scene__text">${inline(text)}</p>`}</li>`;
  });
  return figure('steps', title, `<ol class="stage">${items.join('')}</ol>`);
}

function timeline(source, title) {
  const { head, parts } = split(source);
  const settings = Object.fromEntries(head.map((line) => line.split(/: (.*)/s)));
  const [, amount, unit] = settings.길이?.match(/^([\d.]+)(.*)$/) ?? [];
  const length = Number(amount);
  const [handle, start = '0'] = settings.손잡이?.split(', ') ?? [];
  if (!(length > 0)) throw new Error('"길이: 16초" 같은 줄이 필요합니다.');
  if (!handle) throw new Error('"손잡이: 죽는 순간, 6" 같은 줄이 필요합니다.');
  if (!(Number(start) >= 0 && Number(start) <= length)) throw new Error(`손잡이가 막대 밖에 있습니다: ${start}`);
  if (parts.length === 0) throw new Error('"# 줄 이름"이 하나 이상 필요합니다.');

  const percent = (time) => `${Number(((time / length) * 100).toFixed(3))}%`;
  const tracks = parts.map(({ title: name, lines }) => {
    const bars = [];
    const marks = [];
    const results = [];
    let covered = 0;
    for (const line of lines) {
      const [, result, from, to, text] = line.match(/^(> )?([\d.]+)(?:-([\d.]+))? (.+)$/) ?? [];
      const [begin, end] = [Number(from), Number(to ?? from)];
      if (!text || !(begin <= end && end <= length)) throw new Error(`"${name}"에서 읽을 수 없는 줄입니다: ${line}`);
      if (result) {
        const [label, meaning] = text.split(/: (.*)/s);
        if (!meaning) throw new Error(`"${name}"의 결과에는 "이름: 설명"이 필요합니다: ${line}`);
        if (begin !== covered) throw new Error(`"${name}"의 결과가 ${covered}${unit}에서 끊깁니다.`);
        covered = end;
        results.push(
          `<li class="result result--${RESULTS[label] ?? 'fine'}" data-from="${begin}" data-to="${end}"><span class="result__when">${begin}~${end}${escape(unit)}</span> <span class="stamp">${escape(label)}</span> ${inline(meaning)}</li>`
        );
      } else if (to) {
        bars.push(
          `<span class="bar${bars.length % 2 ? ' bar--other' : ''}" style="left:${percent(begin)};width:${percent(end - begin)}">${escape(text)}</span>`
        );
      } else {
        marks.push(`<span class="mark" style="left:${percent(begin)}"><span>${escape(text)}</span></span>`);
      }
    }
    if (covered !== length) throw new Error(`"${name}"의 결과가 ${covered}${unit}에서 끊깁니다.`);
    return `<div class="track"><p class="track__title">${inline(name)}</p><div class="track__line" aria-hidden="true">${bars.join('')}${marks.join('')}</div><ul class="results">${results.join('')}</ul></div>`;
  });
  return figure('timeline', title, tracks.join(''), { length, unit, handle, start });
}

const kinds = { steps, timeline };

/** Replace the blocks before Markdown becomes HTML, while their titles are still at hand. */
export function drawVisuals() {
  return (tree, file) => {
    const visit = (node) => {
      node.children?.forEach((child, index) => {
        const draw = child.type === 'code' && Object.hasOwn(kinds, child.lang ?? '') && kinds[child.lang];
        if (!draw) return visit(child);
        try {
          if (!child.meta) throw new Error('첫 줄에 제목이 필요합니다.');
          node.children[index] = { type: 'html', value: draw(child.value, child.meta) };
        } catch (error) {
          throw broken(`${file.path}: ${child.lang} 블록을 그릴 수 없습니다. ${error.message}`, error);
        }
        // Tells the page to load the styles and controls.
        file.data.astro.frontmatter.hasVisuals = true;
      });
    };
    visit(tree);
  };
}
