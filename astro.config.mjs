import { defineConfig } from 'astro/config';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import fonts from './src/build/fonts.mjs';
import { frameCode } from './src/markdown/code.mjs';
import { stopOnBroken } from './src/markdown/broken.mjs';
import { failOnBrokenMath, math, plainMathInHeadings } from './src/markdown/math.mjs';
import { drawMermaid } from './src/markdown/mermaid.mjs';
import { drawVisuals } from './src/markdown/visuals.mjs';

function wrapTables() {
  function visit(node) {
    if (!node.children) return;

    node.children = node.children.map((child) => {
      if (child.tagName === 'table') {
        return {
          type: 'element',
          tagName: 'div',
          properties: { className: ['table-scroll'], tabIndex: 0, role: 'group', ariaLabel: '표' },
          children: [child],
        };
      }
      visit(child);
      return child;
    });
  }

  return visit;
}

export default defineConfig({
  site: 'https://junghwan16.github.io',
  base: '/posts',
  build: {
    // One small file to read before the first words show, instead of one that asks for another.
    inlineStylesheets: 'always',
  },
  integrations: [stopOnBroken, fonts()],
  markdown: {
    remarkRehype: {
      footnoteLabel: '각주',
      footnoteBackLabel: '본문으로 돌아가기',
    },
    remarkPlugins: [math, drawVisuals],
    rehypePlugins: [
      rehypeRaw,
      wrapTables,
      frameCode,
      drawMermaid,
      [rehypeKatex, { strict: 'ignore' }],
      failOnBrokenMath,
      plainMathInHeadings,
    ],
    syntaxHighlight: {
      type: 'shiki',
      // Drawn as a diagram. To show Mermaid source as code instead, mark the block `mmd`.
      excludeLangs: ['mermaid'],
    },
    shikiConfig: {
      theme: 'github-dark',
      // Comments, brighter, to stay readable on --code-bg.
      colorReplacements: { '#6a737d': '#9699a1' },
    },
  },
});
