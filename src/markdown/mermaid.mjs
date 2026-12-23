import { createMermaid } from 'mermaid';
import { broken } from './broken.mjs';
// Letter widths of the site's font, so boxes fit their text. Made with:
// mermaid font-table PretendardVariable.ttf --weight 400,700 --alias Pretendard
import pretendard from './pretendard.json' with { type: 'json' };

/** In the colors global.css gives the page. */
function painter(theme, { background, surface, tint, ink, line, border, pie }) {
  const mermaid = createMermaid();
  mermaid.initialize({
    theme,
    fontFamily: 'Pretendard',
    fontTables: [pretendard],
    deterministic: true,
    // Plain colors instead of relative ones, which older browsers can't read.
    output: { cssVariables: false },
    themeVariables: {
      background,
      mainBkg: surface,
      primaryColor: surface,
      secondaryColor: tint,
      tertiaryColor: surface,
      textColor: ink,
      primaryTextColor: ink,
      nodeTextColor: ink,
      primaryBorderColor: border,
      nodeBorder: border,
      lineColor: line,
      edgeLabelBackground: background,
      clusterBkg: background,
      clusterBorder: border,
      noteBkgColor: tint,
      noteTextColor: ink,
      noteBorderColor: border,
      pieStrokeColor: background,
      pieOuterStrokeColor: background,
      pieOpacity: 1,
      ...Object.fromEntries(pie.map((color, index) => [`pie${index + 1}`, color])),
      dropShadow: 'none',
    },
  });
  return mermaid;
}

const light = painter('redux', {
  background: '#faf8f4',
  surface: '#edf2e1',
  tint: '#fbeec6',
  ink: '#2a2930',
  line: '#66625f',
  border: '#8aa07f',
  pie: ['#aecb95', '#f4d182', '#97bfda', '#eaa28b', '#cbabc8', '#ddcba6'],
});

const dark = painter('redux-dark', {
  background: '#171512',
  surface: '#20251c',
  tint: '#3a331b',
  ink: '#efebe3',
  line: '#a8a298',
  border: '#6f8567',
  pie: ['#3f5a39', '#6b5522', '#2f4c66', '#743f30', '#553a55', '#574a30'],
});

function textOf(node) {
  return node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join('');
}

function mermaidBlocks(node, found = []) {
  for (const [index, child] of (node.children ?? []).entries()) {
    const code = child.tagName === 'pre' ? child.children[0] : undefined;
    if (code?.properties?.className?.includes('language-mermaid')) {
      found.push({ parent: node, index, source: textOf(code) });
    } else {
      mermaidBlocks(child, found);
    }
  }
  return found;
}

/** Draw ```mermaid blocks as SVG at build time, so pages need no diagram script. */
export function drawMermaid() {
  return async (tree, file) => {
    for (const [order, { parent, index, source }] of mermaidBlocks(tree).entries()) {
      const id = `diagram-${order + 1}`;
      let inLight, inDark;
      try {
        inLight = await light.render(id, source);
        inDark = await dark.render(`${id}-dark`, source);
      } catch (error) {
        throw broken(`${file.path}: Mermaid 다이어그램을 그릴 수 없습니다. ${error.message}`, error);
      }
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: {
          className: ['diagram'],
          tabIndex: 0,
          role: 'group',
          ariaLabel: '다이어그램',
          style: `--diagram-width: ${Math.ceil(inLight.width)}px`,
        },
        children: [
          { type: 'raw', value: `<div class="diagram__light">${inLight.svg}</div>` },
          { type: 'raw', value: `<div class="diagram__dark">${inDark.svg}</div>` },
        ],
      };
    }
  };
}
