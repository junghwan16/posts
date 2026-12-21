import { defineConfig } from 'astro/config';
import rehypeRaw from 'rehype-raw';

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
  markdown: {
    remarkRehype: {
      footnoteLabel: '각주',
      footnoteBackLabel: '본문으로 돌아가기',
    },
    rehypePlugins: [rehypeRaw, wrapTables],
    shikiConfig: {
      theme: 'github-dark',
    },
  },
});
