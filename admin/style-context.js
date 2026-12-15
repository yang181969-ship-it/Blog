// 从 Markdown 语法树里找出公式和代码的范围，给 style-tools.js 用（toolbar.js 和测试共用）
export function styleContext(doc, tree) {
  const math = [], code = [];
  tree.iterate({
    enter(node) {
      if (node.name === "InlineMath" || node.name === "BlockMath") { math.push({ from: node.from, to: node.to }); return false; }
      if (node.name === "FencedCode" || node.name === "CodeBlock") { code.push({ from: node.from, to: node.to }); return false; }
    },
  });
  return { doc, math, code };
}
