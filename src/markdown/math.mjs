import remarkMath from 'remark-math';
import { broken } from './broken.mjs';

const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/;
const TEXT_COMMAND = /\\(?:text|textbf|textit|textrm|textsf|texttt|mbox)\s*\{[^{}]*\}/g;

function* walk(node) {
  yield node;
  for (const child of node.children ?? []) yield* walk(child);
}

/**
 * Whether `$…$` is a sentence with dollar signs in it, not a formula: "$20에서 $30",
 * "20$였다가 30$", "$HOME/$USER". The first rules are Pandoc's: no space just inside
 * the dollar signs, no digit right after. Hangul in a formula belongs in \text{…}.
 */
function isPlainDollars(source, start, end) {
  const inner = source.slice(start + 1, end - 1);
  return (
    /^\s|\s$/.test(inner) ||
    /[0-9A-Za-z]/.test(source[end] ?? '') ||
    HANGUL.test(inner.replace(TEXT_COMMAND, ''))
  );
}

/** `$…$` and `$$…$$`, without turning ordinary dollar signs into formulas. */
export function math() {
  remarkMath.call(this);
  const parse = this.parser;

  // Escape a dollar sign that opens no formula and parse again, so that the Markdown
  // around it (bold, links) still works.
  this.parser = (document, file) => {
    let source = String(document);
    for (;;) {
      const tree = parse(source, file);
      let plain;
      for (const node of walk(tree)) {
        if (node.type !== 'inlineMath') continue;
        const start = node.position.start.offset;
        const end = node.position.end.offset;
        if (source[start + 1] !== '$' && isPlainDollars(source, start, end)) {
          plain = start;
          break;
        }
      }
      if (plain === undefined) return tree;
      source = `${source.slice(0, plain)}\\${source.slice(plain)}`;
    }
  };

  return (tree, file) => {
    for (const node of walk(tree)) {
      if (node.type !== 'inlineMath' && node.type !== 'math') continue;
      // Tells the page to load the KaTeX stylesheet.
      file.data.astro.frontmatter.hasMath = true;
    }
    // `$$…$$` alone in a paragraph is a display formula even when written on one line.
    for (const node of walk(tree)) {
      const [only, ...rest] = node.type === 'paragraph' ? node.children : [];
      if (only?.type !== 'inlineMath' || rest.length > 0) continue;
      const { start, end } = only.position;
      if (end.offset - start.offset - only.value.length < 4) continue;
      only.data.hProperties.className = ['language-math', 'math-display'];
    }
  };
}

function find(node, test) {
  for (const child of walk(node)) if (test(child)) return child;
}

/**
 * KaTeX writes a formula three times (MathML, source, visual HTML), and all three would
 * end up in the table of contents. In headings, keep only the MathML, which browsers draw.
 */
export function plainMathInHeadings() {
  return (tree) => {
    for (const heading of walk(tree)) {
      if (!/^h[1-6]$/.test(heading.tagName ?? '')) continue;
      for (const parent of walk(heading)) {
        parent.children = parent.children?.map((child) => {
          if (!child.properties?.className?.includes('katex')) return child;
          const formula = find(child, (node) => node.tagName === 'math');
          const semantics = find(formula, (node) => node.tagName === 'semantics');
          semantics.children = semantics.children.filter((node) => node.tagName !== 'annotation');
          return formula;
        });
      }
    }
  };
}

/** Stop the build on a formula KaTeX can't read, instead of publishing it in red. */
export function failOnBrokenMath() {
  return (_tree, file) => {
    const message = file.messages.find(({ source }) => source === 'rehype-katex');
    if (!message) return;
    const reason = message.cause?.message ?? message.reason;
    throw broken(`${file.path}: 수식을 읽을 수 없습니다. ${reason}`, message);
  };
}
