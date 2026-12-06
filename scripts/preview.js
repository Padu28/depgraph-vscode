// Renders the graph UI in a normal browser using the test fixture (no VS Code needed):
//   npm run compile && node scripts/preview.js [folder]  -> writes preview.html, open it in a browser
const fs = require('node:fs');
const path = require('node:path');
const { analyze } = require('../out/analysis/graph');
const { BODY } = require('../out/webviewBody');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'test', 'fixture'));
const skip = new Set(['node_modules', '.git', 'dist', 'out', 'build', '__pycache__', '.venv', 'venv']);
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|js|jsx|mjs|cjs|py)$/.test(e.name)) files.push({ path: path.relative(root, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8') });
  }
})(root);
const analysis = analyze(files, { ignoreTypeOnly: true });
const media = path.join(__dirname, '..', 'media');
const html = `<!doctype html><html><head><meta charset="utf-8"><title>DepGraph preview</title>
<style>${fs.readFileSync(path.join(media, 'graph.css'), 'utf8')}</style></head><body>${BODY}
<script>window.__DEPGRAPH_DATA__ = ${JSON.stringify(analysis)};</script>
<script>${fs.readFileSync(path.join(media, 'graph.js'), 'utf8')}</script></body></html>`;
const out = path.join(__dirname, '..', 'preview.html');
fs.writeFileSync(out, html);
console.log(`${analysis.stats.files} files, ${analysis.stats.cycles} cycles -> ${out}`);
