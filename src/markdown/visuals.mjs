import { existsSync } from 'node:fs';
import { cutTo, digits, fill, fits, share, words } from '../scripts/formula.mjs';
import { broken } from './broken.mjs';
import { parse, parseWords } from './formula.mjs';

/**
 * ```steps, ```timeline, ```bars, ```runs, ```chart, ```quiz, ```flow, ```try and ```widget blocks, drawn as plain
 * HTML at build time. src/scripts/visuals.ts only adds the controls, so without JavaScript a block still reads from
 * top to bottom. Which one to use for what is in AGENTS.md.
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
 *
 * ```bars 제목                         A still picture. Every row shares one scale.
 * 길이: 100ms
 * 칸: 25                              Cuts bars into pieces this long. May be left out.
 * 눈금: 0, 50, 100                     May be left out.
 * 배치: 나란히                          Two groups beside each other, to compare. Narrow screens stack them.
 * # 방법 A                            Groups the rows below it. May be left out.
 * CPU 1: 0-100 = 100ms               The value after "=" stands at the end of the row.
 * CPU 2: 0-40 읽기, 40-100 쓰기         Bars can carry names.
 * 쉬는 CPU: 6개                        Anything else is shown as text.
 * > 이 묶음을 설명하는 글.
 * ```
 *
 * ```runs 제목                         Which days each run covers, and when it starts.
 * 날짜: 1월 2일, 3일, 4일               One column a day, in a row.
 * # 방법 A                            Groups the rows below it. May be left out.
 * ds 2일: 2일-3일, 실행 3일             From 2일 0시 to 3일 0시. The dot stands at 3일 0시.
 * ds 3일: 실행 3일 10시                 No days of its own, only a start.
 * ds 4일: 4일-5일, 건너뜀               Never run. The word stands at the end of the row.
 * 센 노출: 0 !                         Anything else is shown as text, and a last "!" warns.
 * > 이 묶음을 설명하는 글.
 * ```
 *
 * A runs block with "시계: 지금, 2일 12시" under its days gets a clock to drag or play, starting there.
 *
 * Bars and runs can also have states, one shown at a time. The lines before the first state hold for all.
 * 손잡이: 다시 돌리는 때                  A slider through the states. "고르기: …" gives a button for each instead.
 * = 월요일 오전                        A state, with the same kind of lines as above.
 * …
 * = 화요일 오전
 * …
 *
 * ```chart 제목                        A line to point at. Moves to the nearest point.
 * 가로: 기다린 시간, 시간                  A name and a unit for each axis.
 * 세로: 놓친 노출, 건
 * # 토요일                            A line. One or two of them.
 * 0: 30, 1: 19, 2: 14
 * ```
 *
 * ```quiz 물음                         Asks before the text tells. One "(o)" is right.
 * (x) 토요일이 채워진다: 왜 아닌지 알려 주는 글.
 * (o) 일요일이 두 배가 된다: 왜 그런지 알려 주는 글.
 * ```
 *
 * ```flow 제목                         Tasks to run, fail and run again, as Airflow would.
 * 실패: notify                        Fails on the first run. May be left out.
 * wait -> aggregate
 * aggregate -> export, notify
 * ```
 *
 * ```try 제목                          The reader's own numbers in, what follows from them out.
 * 넣기: limit = CPU Limit, 0.1-16, 0.5, 1   Name, lowest and highest, step, and the number it starts with.
 * 고르기: node = 노드의 CPU, 8 16 32, 32     A few numbers to choose from, and the one it starts with.
 * 셈: go = max(2, ceil(limit))         Worked out from the names above it. May be left out.
 * # GOMAXPROCS
 * 전체: node                           How long a full bar is. Any sum will do.
 * Go 1.25: go = {go}개                 A bar, and the words at the end of its row.
 * > go > limit: 글 {go - limit}        The first line that holds is shown. They come after the last row.
 * > 글                                 No condition: when none of the others holds.
 * ```
 *
 * ```widget 이름: 제목                   A picture with code of its own, src/widgets/이름.ts.
 * 자바스크립트가 없을 때 대신 보이는 글.
 * ```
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
  return `<figure class="visual visual--${kind}" data-visual="${kind}" role="group" aria-label="${escape(title)}"${attributes.join('')}><p class="visual__title">${inline(title)}</p>${body}</figure>`;
}

const stateOf = (item) => Object.keys(STATES).find((state) => item.endsWith(` ${state}`));

/** "100 처리 중, 101 대기" is laid out as columns. Anything else stays a value, and a last "!" warns. */
function row({ name, value }, before) {
  const old = before?.find((other) => other.name === name)?.value;
  const items = value.split(', ');
  if (items.every(stateOf)) {
    const pieces = items.map((item) => {
      const state = stateOf(item);
      const label = item.slice(0, -state.length - 1);
      return `<span class="piece piece--${STATES[state]}"><span class="piece__label">${escape(label)}</span> ${state}</span>`;
    });
    return `<dt>${escape(name)}</dt><dd class="pieces">${pieces.join(' ')}</dd>`;
  }
  const warns = value.endsWith(' !');
  const classes = ['value', warns && 'value--lost', before && old !== value && 'is-changed'].filter(Boolean);
  return `<dt>${escape(name)}</dt><dd class="${classes.join(' ')}">${inline(warns ? value.slice(0, -2) : value)}</dd>`;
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
    const rows = values.map((value) => row(value, scenes[index - 1]?.values)).join('');
    return `<li class="scene"><p class="scene__title"><span class="scene__number">${index + 1}</span> ${inline(name)}</p>${
      rows && `<dl class="values">${rows}</dl>`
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
          `<span class="bar${bars.length % 2 ? ' bar--other' : ''}" style="left:${percent(begin)};width:${percent(end - begin)}"><span>${escape(text)}</span></span>`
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

/** Roughly how wide a label is in the body type, in em, so every group of rows can share its columns. */
function widthOf(text) {
  const wide = (letter) => (/[\u1100-\uffff]/.test(letter) ? 0.9 : /[A-Z]/.test(letter) ? 0.72 : letter === ' ' ? 0.25 : 0.6);
  return Array.from(text, wide).reduce((sum, width) => sum + width, 0);
}

function bars(source) {
  const { head, parts } = split(source);
  const settings = {};
  const loose = [];
  for (const line of head) {
    const [, name, value] = line.match(/^(길이|칸|눈금|배치): (.+)$/) ?? [];
    if (name) settings[name] = value;
    else loose.push(line);
  }
  const [, amount, unit] = settings.길이?.match(/^([\d.]+)(.*)$/) ?? [];
  const length = Number(amount);
  if (!(length > 0)) throw new Error('"길이: 100ms" 같은 줄이 필요합니다.');
  const cell = Number(settings.칸 ?? length);
  if (!(cell > 0 && Number.isInteger(length / cell))) throw new Error(`칸이 길이에 맞지 않습니다: ${settings.칸}`);
  const groups = [...(loose.length ? [{ lines: loose }] : []), ...parts];
  if (groups.length === 0) throw new Error('"CPU 1: 0-100" 같은 줄이 필요합니다.');
  const beside = settings.배치 === '나란히';
  if (settings.배치 && !(beside && groups.length === 2)) throw new Error('"배치: 나란히"는 묶음이 둘일 때만 씁니다.');

  const percent = (at) => `${Number(((at / length) * 100).toFixed(3))}%`;
  const range = /^([\d.]+)-([\d.]+)(?: (.+))?$/;
  let labelWidth = 0;
  let valueWidth = 0;
  const drawnGroups = groups.map(({ title: name, lines }) => {
    const notes = lines.filter((line) => line.startsWith('> ')).map((line) => line.slice(2));
    const rows = lines.filter((line) => !line.startsWith('> ')).map((line) => {
      const [, label, content] = line.match(/^([^:]+): (.+)$/) ?? [];
      if (!label) throw new Error(`읽을 수 없는 줄입니다: ${line}`);
      const [drawn, value = ''] = content.split(' = ');
      labelWidth = Math.max(labelWidth, widthOf(label));
      valueWidth = Math.max(valueWidth, widthOf(value));
      const pieces = drawn.split(', ').map((piece) => piece.match(range));
      if (!pieces.every(Boolean)) {
        if (/^[\d.]+-/.test(content)) throw new Error(`읽을 수 없는 막대입니다: ${line}`);
        return `<p class="bars__label">${inline(label)}</p><p class="bars__text">${inline(content)}</p>`;
      }
      let covered = 0;
      const drawnBars = pieces.map(([, from, to, text = ''], index) => {
        const [begin, end] = [Number(from), Number(to)];
        if (!(covered <= begin && begin < end && end <= length)) throw new Error(`막대가 겹치거나 길이를 넘습니다: ${line}`);
        covered = end;
        const count = (end - begin) / cell;
        if (settings.칸 && !Number.isInteger(count)) throw new Error(`막대가 칸에 맞지 않습니다: ${line}`);
        const cells = settings.칸 ? '<i></i>'.repeat(count) : '<i></i>';
        return `<span class="bars__bar${index % 2 ? ' bars__bar--other' : ''}" style="left:${percent(begin)};width:${percent(end - begin)}">${text && `<b>${escape(text)}</b> `}${cells}</span>`;
      });
      const named = pieces.some(([, , , text]) => text) ? ' bars__line--named' : '';
      return `<p class="bars__label">${inline(label)}</p><p class="bars__line${named}">${drawnBars.join('')}</p>${value && `<p class="bars__value">${inline(value)}</p>`}`;
    });
    if (rows.length === 0) throw new Error(`"${name}"에 막대가 없습니다.`);
    return { name, rows, notes };
  });

  const marks = settings.눈금?.split(', ').map(Number) ?? [];
  if (!marks.every((mark) => mark >= 0 && mark <= length)) throw new Error(`눈금이 막대 밖에 있습니다: ${settings.눈금}`);
  const scale = marks.map((mark, index) => {
    const side = mark === 0 ? ' class="is-first"' : mark === length ? ' class="is-last"' : '';
    return `<span${side} style="left:${percent(mark)}">${mark}${index === marks.length - 1 ? escape(unit) : ''}</span>`;
  });
  const last = drawnGroups.length - 1;
  const html = drawnGroups.map(({ name, rows, notes }, index) => {
    const axis = (beside || index === last) && scale.length ? `<p class="bars__scale" aria-hidden="true">${scale.join('')}</p>` : '';
    const group = `${name ? `<p class="bars__title">${inline(name)}</p>` : ''}<div class="bars">${rows.join('')}${axis}</div>${notes.map((note) => `<p class="bars__note">${inline(note)}</p>`).join('')}`;
    return beside ? `<div>${group}</div>` : group;
  });
  return { html: beside ? `<div class="bars__beside">${html.join('')}</div>` : html.join(''), labelWidth, valueWidth };
}

function runs(source) {
  const { head, parts } = split(source);
  const [setting, ...rest] = head;
  const clock = rest[0]?.match(/^시계: (.+)$/)?.[1].split(', ');
  const loose = clock ? rest.slice(1) : rest;
  const days = setting?.match(/^날짜: (.+)$/)?.[1].split(', ') ?? [];
  const numbers = days.map((day) => Number(day.match(/(\d+)일$/)?.[1]));
  if (!numbers.length || !numbers.every((number, index) => number === numbers[0] + index)) {
    throw new Error('"날짜: 1월 2일, 3일, 4일"처럼 이어진 날짜가 필요합니다.');
  }
  const groups = [...(loose.length ? [{ lines: loose }] : []), ...parts];
  if (groups.length === 0) throw new Error('"ds 2일: 2일-3일, 실행 3일" 같은 줄이 필요합니다.');

  const moment = /^(\d+)일(?: (\d+)시)?$/;
  const at = (text, line) => {
    const [, day, hour = 0] = text.match(moment) ?? [];
    const place = (Number(day) + Number(hour) / 24 - numbers[0]) / days.length;
    if (!(place >= 0 && place <= 1 && hour < 24)) throw new Error(`날짜 밖에 있거나 읽을 수 없는 때입니다: ${line}`);
    return place;
  };
  const percent = (place) => `${Number((place * 100).toFixed(3))}%`;
  const say = (text) => (text.endsWith('시') ? text : `${text} 0시`);
  let labelWidth = 0;
  let valueWidth = 0;
  let hasSpan = false;
  const drawn = groups.map(({ title: name, lines }) => {
    const notes = lines.filter((line) => line.startsWith('> ')).map((line) => line.slice(2));
    const rows = lines.filter((line) => !line.startsWith('> ')).map((line) => {
      const [, label, content] = line.match(/^([^:]+): (.+)$/) ?? [];
      if (!label) throw new Error(`읽을 수 없는 줄입니다: ${line}`);
      labelWidth = Math.max(labelWidth, widthOf(label));
      const named = `<p class="bars__label">${inline(label)}</p>`;
      const [run, from, to, start] = content.match(/^(?:([^-,]+)-([^-,]+), )?(?:실행 (.+)|건너뜀)$/) ?? [];
      if (!run || !(from || start)) {
        if (/^(\d+일|실행|건너뜀)/.test(content)) throw new Error(`읽을 수 없는 줄입니다: ${line}`);
        const warns = content.endsWith(' !');
        return `${named}<p class="bars__text${warns ? ' value--lost' : ''}">${inline(warns ? content.slice(0, -2) : content)}</p>`;
      }
      let span = '';
      if (from) {
        const [begin, end] = [at(from, line), at(to, line)];
        if (!(begin <= end)) throw new Error(`간격의 끝이 시작보다 앞에 있습니다: ${line}`);
        hasSpan = true;
        const looks = begin === end ? ' runs__span--empty' : start ? '' : ' runs__span--skipped';
        span = `<span class="runs__span${looks}" style="left:${percent(begin)};width:${percent(end - begin)}"></span>`;
      }
      const dot = start ? `<span class="runs__start" style="left:${percent(at(start, line))}"></span>` : '';
      const spoken = `${from ? `${say(from)}부터 ${say(to)}까지${start ? ', ' : ''}` : ''}${start ? `${say(start)}에 실행` : ''}`;
      if (!start) valueWidth = Math.max(valueWidth, widthOf('건너뜀'));
      return `${named}<p class="runs__line">${'<i></i>'.repeat(days.length)}${span}${dot}<span class="visually-hidden">${escape(spoken)}</span></p>${start ? '' : '<p class="bars__value">건너뜀</p>'}`;
    });
    if (rows.length === 0) throw new Error(`"${name}"에 실행이 없습니다.`);
    return { name, rows, notes };
  });

  const axis = `<p class="runs__days" aria-hidden="true">${days.map((day) => `<span>${escape(day)}</span>`).join('')}</p>`;
  const html = drawn.map(
    ({ name, rows, notes }) =>
      `${name ? `<p class="bars__title">${inline(name)}</p>` : ''}<div class="bars runs">${axis}${rows.join('')}</div>${notes.map((note) => `<p class="bars__note">${inline(note)}</p>`).join('')}`
  );
  const key = `<p class="runs__key" aria-hidden="true">${hasSpan ? '<span><i class="runs__span"></i> 맡은 간격</span> ' : ''}<span><i class="runs__start"></i> 실행 시작</span></p>`;
  const data = clock && { clock: clock[0], start: at(clock[1] ?? days[0], setting) * days.length, days: days.join(',') };
  return { html: html.join(''), key, labelWidth, valueWidth, data };
}

/** One picture, or one for each "= 이름" with a control to move between them. All share their columns. */
function pictures(kind, draw) {
  return (source, title) => {
    const [common, ...rest] = `\n${source.trim()}`.split(/\n= +/);
    const [line, way, name] = common.match(/\n(손잡이|고르기): (.+)/) ?? [];
    if (Boolean(way) !== rest.length > 1) throw new Error('"손잡이: 이름"이나 "고르기: 이름", 그리고 "= 상태"가 둘 이상 함께 있어야 합니다.');
    const settings = common.replace(line ?? '', '');
    const states = rest.map((text) => {
      const [, label, lines] = text.match(/^(.+)\n([\s\S]+)$/) ?? [];
      if (!label) throw new Error(`상태가 비어 있습니다: ${text}`);
      return { label, ...draw(`${settings}\n${lines}`) };
    });
    const all = way ? states : [draw(settings)];
    if (way && all.some(({ data }) => data)) throw new Error('시계와 상태는 함께 쓸 수 없습니다.');

    const em = (width) => `${Number(width.toFixed(2))}em`;
    const widest = (key) => Math.max(...all.map((one) => one[key]));
    const columns = `${em(widest('labelWidth'))} minmax(0,1fr)${widest('valueWidth') ? ` ${em(widest('valueWidth'))}` : ''}`;
    const html = way
      ? `<div class="states">${states.map(({ label, html }) => `<div class="state"><p class="state__name">${inline(label)}</p>${html}</div>`).join('')}</div>`
      : all[0].html;
    const data = way ? { control: way === '손잡이' ? 'slider' : 'choices', name } : all[0].data;
    return figure(kind, title, `<div style="--columns:${columns}">${html}${all[0].key ?? ''}</div>`, data);
  };
}

function chart(source, title) {
  const { head, parts } = split(source);
  const axis = (name) => {
    const [, label, unit] = head.find((line) => line.startsWith(`${name}: `))?.match(/^[^:]+: ([^,]+), (.+)$/) ?? [];
    if (!label) throw new Error(`"${name}: 이름, 단위" 줄이 필요합니다.`);
    return { label, unit };
  };
  const [x, y] = [axis('가로'), axis('세로')];
  if (parts.length < 1 || parts.length > 2) throw new Error('"# 줄 이름"이 하나나 둘 필요합니다.');
  const series = parts.map(({ title: name, lines }) => {
    const points = lines.join(', ').split(', ').map((point) => point.match(/^([\d.]+): ([\d.]+)$/)?.slice(1).map(Number));
    if (points.length < 2 || !points.every(Boolean)) throw new Error(`"${name}"에서 읽을 수 없는 점이 있습니다.`);
    if (!points.every(([at], index) => index === 0 || at > points[index - 1][0])) throw new Error(`"${name}"의 점이 가로 순서대로가 아닙니다.`);
    return { name, points };
  });
  const places = series[0].points.map(([at]) => at);
  if (!series.every(({ points }) => points.length === places.length && points.every(([at], index) => at === places[index]))) {
    throw new Error('모든 줄의 가로 값이 같아야 합니다.');
  }
  const [first, last] = [places[0], places.at(-1)];
  const top = Math.max(...series.flatMap(({ points }) => points.map(([, value]) => value)));
  const spot = ([at, value]) => [((at - first) / (last - first)) * 100, 100 - (value / top) * 100].map((n) => Number(n.toFixed(2)));
  const lines = series.map(({ points }, index) => {
    const path = points.map((point) => spot(point).join(' ')).join(' L');
    return `${index === 0 && series.length === 1 ? `<path class="chart__area" fill="none" d="M${path} L100 100 L0 100Z"/>` : ''}<path class="chart__line${index ? ' chart__line--other' : ''}" fill="none" d="M${path}"/>`;
  });
  const unit = escape(y.unit);
  const names = series.length > 1 ? `<p class="chart__names" aria-hidden="true">${series.map(({ name }, index) => `<span><i class="chart__swatch${index ? ' chart__swatch--other' : ''}"></i> ${escape(name)}</span>`).join(' ')}</p>` : '';
  const spoken = series.map(({ name, points }) => `${name}: ${points.map(([at, value]) => `${at}${x.unit} ${value}${y.unit}`).join(', ')}`).join('. ');
  const data = { points: JSON.stringify(series), x: x.label, xunit: x.unit, y: y.label, yunit: y.unit, top };
  return figure('chart', title, `<p class="visually-hidden chart__spoken">${escape(spoken)}</p>${names}<div class="chart"><div class="chart__plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg><span class="chart__top" aria-hidden="true">${top}${unit}</span><span class="chart__zero" aria-hidden="true">0</span></div><p class="chart__ends" aria-hidden="true"><span>${first}${escape(x.unit)}</span><span>${escape(x.label)}</span><span>${last}${escape(x.unit)}</span></p></div>`, data);
}

function quiz(source, title) {
  const answers = source.trim().split('\n').map((line) => {
    const [, mark, label, why] = line.match(/^\(([ox])\) (.+?): (.+)$/) ?? [];
    if (!mark) throw new Error(`"(o) 답: 까닭"이나 "(x) 답: 까닭"이 아닌 줄입니다: ${line}`);
    return { right: mark === 'o', label, why };
  });
  if (answers.length < 2 || answers.filter(({ right }) => right).length !== 1) throw new Error('답은 둘 이상, 맞는 답은 하나여야 합니다.');
  const items = answers.map(({ right, label, why }) => `<li class="answer" data-right="${right}"><p class="answer__label">${inline(label)}</p><p class="answer__why"><span class="stamp">${right ? '맞다' : '아니다'}</span> ${inline(why)}</p></li>`);
  return figure('quiz', title, `<ul class="answers">${items.join('')}</ul>`);
}

function flow(source, title) {
  const lines = source.trim().split('\n').map((line) => line.trim());
  const fails = lines[0].match(/^실패: (.+)$/)?.[1];
  const next = new Map();
  for (const line of fails ? lines.slice(1) : lines) {
    const [, from, to] = line.match(/^(\S+) -> (.+)$/) ?? [];
    if (!from) throw new Error(`"태스크 -> 태스크" 꼴이 아닌 줄입니다: ${line}`);
    const targets = to.split(', ');
    next.set(from, [...(next.get(from) ?? []), ...targets]);
    for (const target of targets) if (!next.has(target)) next.set(target, []);
  }
  const names = [...next.keys()];
  if (fails && !next.has(fails)) throw new Error(`실패할 태스크가 그림에 없습니다: ${fails}`);
  // A task stands one step after the last task it waits for.
  const depth = (name, seen = []) => {
    if (seen.includes(name)) throw new Error(`태스크가 서로를 기다립니다: ${name}`);
    const before = names.filter((other) => next.get(other).includes(name));
    return before.length ? 1 + Math.max(...before.map((other) => depth(other, [...seen, name]))) : 0;
  };
  const levels = [];
  for (const name of names) (levels[depth(name)] ??= []).push(name);
  const task = (name) => `<li class="task" data-task="${escape(name)}" data-next="${escape(next.get(name).join(','))}"><code>${escape(name)}</code>${next.get(name).length ? `<span class="task__next"> 다음은 ${escape(next.get(name).join(', '))}</span>` : ''}</li>`;
  return figure('flow', title, `<ol class="flow">${levels.map((level) => `<li class="flow__level"><ul>${level.map(task).join('')}</ul></li>`).join('')}</ol>`, fails ? { fails } : {});
}

/** The reader's own numbers. Drawn here with the numbers it starts with, and checked with every other one. */
function tryOut(source, title) {
  const { head, parts } = split(source);
  const inputs = [];
  const sums = [];
  const names = [];
  const known = (name) => {
    if (names.includes(name)) throw new Error(`이름이 겹칩니다: ${name}`);
    names.push(name);
  };
  for (const line of head) {
    const [, kind, name, rest] = line.match(/^(넣기|고르기|셈): ([a-z]\w*) = (.+)$/) ?? [];
    if (!kind) throw new Error(`읽을 수 없는 줄입니다: ${line}`);
    if (kind === '셈') {
      sums.push([name, parse(rest, names)]);
    } else {
      const [label, range, ...numbers] = rest.split(', ');
      const start = Number(numbers.at(-1));
      if (kind === '넣기') {
        const [low, high] = range?.split('-').map(Number) ?? [];
        const step = Number(numbers[0]);
        if (!(numbers.length === 2 && low < high && step > 0 && start >= low && start <= high)) throw new Error(`"넣기: 이름 = 글, 0.1-16, 0.5, 1" 꼴이 아닙니다: ${line}`);
        inputs.push({ name, label, low, high, step, start });
      } else {
        const choices = range?.split(' ').map(Number) ?? [];
        if (!(numbers.length === 1 && choices.length > 1 && choices.includes(start))) throw new Error(`"고르기: 이름 = 글, 8 16 32, 32" 꼴이 아닙니다: ${line}`);
        inputs.push({ name, label, choices, start });
      }
    }
    known(name);
  }
  if (inputs.length === 0) throw new Error('"넣기"나 "고르기"가 하나 이상 필요합니다.');
  if (parts.length === 0) throw new Error('"# 묶음 이름"이 하나 이상 필요합니다.');

  const notes = [];
  const groups = parts.map(({ title: name, lines: [first, ...lines] }) => {
    const whole = first?.match(/^전체: (.+)$/)?.[1];
    if (!whole) throw new Error(`"${name}" 아래 첫 줄에 "전체: 100"이 필요합니다.`);
    const rows = lines.flatMap((line) => {
      if (line.startsWith('> ')) {
        const [, when, text] = line.match(/^> (?:([^:{}가-힣]+): )?(.+)$/);
        notes.push([when ? parse(when, names) : null, parseWords(text, names)]);
        return [];
      }
      const [, label, bar, value] = line.match(/^([^:]+): (.+?) = (.+)$/) ?? [];
      if (!label) throw new Error(`"이름: 식 = 글" 꼴이 아닌 줄입니다: ${line}`);
      if (notes.length) throw new Error(`">" 줄은 모든 막대 뒤에 씁니다: ${line}`);
      return [{ label, bar: parse(bar, names), value: parseWords(value, names) }];
    });
    return { name, whole: parse(whole, names), rows };
  });
  if (notes.length === 0) throw new Error('결과를 말로 적는 "> 글"이 하나 이상 필요합니다.');

  // Every number a reader can reach by pressing. A sum that breaks, or a case no line speaks of, stops the build.
  const reach = ({ choices, low, high, step, start }) =>
    choices ?? [low, start, high, ...Array.from({ length: Math.floor(high / step) }, (_, index) => (index + 1) * step)].filter((value) => value >= low && value <= high);
  const all = inputs.reduce((sets, input) => sets.flatMap((set) => reach(input).map((value) => ({ ...set, [input.name]: value }))), [{}]);
  let valueWidth = 0;
  const rows = groups.flatMap(({ whole, rows }) => rows.map((row) => ({ ...row, whole })));
  for (const given of all) {
    const values = fill(given, sums);
    const at = JSON.stringify(given);
    if (fits(notes, values) < 0) throw new Error(`맞는 ">" 줄이 없습니다: ${at}`);
    if (/NaN|∞/.test(words(notes[fits(notes, values)][1], values))) throw new Error(`글에 들어갈 값을 셈할 수 없습니다: ${at}`);
    for (const { label, bar, value, whole } of rows) {
      const text = words(value, values);
      if (!Number.isFinite(share(bar, whole, values)) || /NaN|∞/.test(text)) throw new Error(`"${label}"을 셈할 수 없습니다: ${at}`);
      valueWidth = Math.max(valueWidth, widthOf(text));
    }
  }

  const values = fill(Object.fromEntries(inputs.map(({ name, start }) => [name, start])), sums);
  const em = (width) => `${Number(width.toFixed(2))}em`;
  const columns = `${em(Math.max(...rows.map(({ label }) => widthOf(label))))} minmax(0,1fr) ${em(valueWidth)}`;
  // Stands where the controls will, in the same size, so nothing moves when they come.
  const places = inputs.map(({ label, choices, start }) => {
    const place = choices ? `<span class="choices">${choices.map((choice) => `<span class="choice">${digits(choice)}</span>`).join('')}</span>` : `<span class="stepper"><span class="stepper__turn">−</span><span class="stepper__number">${start}</span><span class="stepper__turn">+</span></span>`;
    return `<p class="control__name">${inline(label)}</p>${place}`;
  });
  const given = `<p class="try__given">${inputs.map(({ label, start }) => `${inline(label)} <b>${digits(start)}</b>`).join(', ')}일 때</p>`;
  const drawn = groups.map(({ name, whole, rows }) => {
    const lines = rows.map(({ label, bar, value }) => `<p class="bars__label">${inline(label)}</p><p class="bars__line try__line"><span class="try__bar" style="clip-path:${cutTo(share(bar, whole, values))}"></span></p><p class="bars__value">${escape(words(value, values))}</p>`);
    return `<p class="bars__title">${inline(name)}</p><div class="bars">${lines.join('')}</div>`;
  });
  const shown = fits(notes, values);
  const told = notes.map(([, text], index) => `<p class="bars__note${index === shown ? ' is-on' : ''}">${escape(words(text, values))}</p>`);
  const data = { sums: JSON.stringify({ inputs, sums, rows: rows.map(({ bar, whole, value }) => [bar, whole, value]), notes }) };
  return figure('try', title, `<div class="controls" aria-hidden="true">${places.join('')}</div>${given}<div style="--columns:${columns}">${drawn.join('')}</div><div class="try__notes">${told.join('')}</div>`, data);
}

function widget(source, title) {
  const [, name, heading] = title.match(/^([a-z-]+): (.+)$/) ?? [];
  if (!name) throw new Error('첫 줄에 "이름: 제목"이 필요합니다.');
  if (!existsSync(new URL(`../widgets/${name}.ts`, import.meta.url))) throw new Error(`src/widgets/${name}.ts가 없습니다.`);
  if (!source.trim()) throw new Error('자바스크립트가 없을 때 보일 글이 필요합니다.');
  return figure('widget', heading, `<p class="widget__still">${inline(source.trim().replace(/\n/g, ' '))}</p>`, { widget: name });
}

const kinds = { chart, quiz, flow, widget, try: tryOut, steps, timeline, bars: pictures('bars', bars), runs: pictures('runs', runs) };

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
