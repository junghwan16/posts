const NAMES = { plaintext: 'text', mmd: 'mermaid' };

/** Puts the bar with the language above every code block, so nothing moves down when the copy button arrives (article.ts). */
export function frameCode() {
  function visit(node) {
    if (!node.children) return;
    node.children = node.children.map((child) => {
      if (child.tagName !== 'pre' || !child.properties?.dataLanguage) {
        visit(child);
        return child;
      }
      const language = child.properties.dataLanguage;
      const box = (tagName, className, children) => ({ type: 'element', tagName, properties: { className: [className] }, children });
      const name = box('span', 'code-block__lang', [{ type: 'text', value: NAMES[language] ?? language }]);
      return box('div', 'code-block', [box('div', 'code-block__toolbar', [name]), child]);
    });
  }

  return visit;
}
