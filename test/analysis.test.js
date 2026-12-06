// Run with: npm test   (compiles TypeScript first, then tests the pure analysis core)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseJsImports, parsePyImports } = require('../out/analysis/parser');
const { Resolver, normalize } = require('../out/analysis/resolver');
const { analyze } = require('../out/analysis/graph');

function loadFixture() {
  const root = path.join(__dirname, 'fixture');
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|js|py)$/.test(e.name)) files.push({ path: path.relative(root, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8') });
    }
  })(root);
  return files;
}

test('JS parser: all import forms, comments ignored, line numbers', () => {
  const src = [
    "import a from './a';",
    "import { b, c } from \"./bc\";",
    "import type { T } from './types';",
    "// import nope from './commented';",
    "/* require('./also-commented') */",
    "export * from './re';",
    "const d = require('./d');",
    "const e = await import('./e');",
    "import './side-effect';",
  ].join('\n');
  const refs = parseJsImports(src);
  assert.deepEqual(refs.map((r) => r.spec), ['./a', './bc', './types', './re', './d', './e', './side-effect']);
  assert.equal(refs.find((r) => r.spec === './types').typeOnly, true);
  assert.equal(refs.find((r) => r.spec === './e').line, 8);
});

test('Python parser: relative, absolute, multi, docstrings ignored', () => {
  const src = '"""\nimport fake\n"""\nimport os, json as j\nfrom . import models, views\nfrom ..core.db import session\nfrom pkg.sub import thing  # comment\n';
  assert.deepEqual(parsePyImports(src).map((r) => r.spec), ['os', 'json', '.models', '.views', '..core.db', 'pkg.sub']);
});

test('resolver: extensions, index files, .js->.ts, aliases, python packages', () => {
  const r = new Resolver(['src/a.ts', 'src/lib/index.ts', 'src/util.ts', 'app/pkg/__init__.py', 'app/pkg/mod.py', 'app/main.py']);
  assert.deepEqual(r.resolve('src/x.ts', './a'), { kind: 'file', path: 'src/a.ts' });
  assert.deepEqual(r.resolve('src/x.ts', './lib'), { kind: 'file', path: 'src/lib/index.ts' });
  assert.deepEqual(r.resolve('src/x.ts', './util.js'), { kind: 'file', path: 'src/util.ts' });
  assert.deepEqual(r.resolve('src/deep/y.ts', '@/a'), { kind: 'file', path: 'src/a.ts' });
  assert.deepEqual(r.resolve('src/x.ts', '@scope/pkg/sub'), { kind: 'external', name: '@scope/pkg' });
  assert.deepEqual(r.resolve('app/main.py', 'pkg.mod'), { kind: 'file', path: 'app/pkg/mod.py' });
  assert.deepEqual(r.resolve('app/pkg/mod.py', '.'), { kind: 'file', path: 'app/pkg/__init__.py' });
  assert.equal(normalize('a/../../b'), null);
});

test('fixture: finds exactly the 3 circular dependencies', () => {
  const a = analyze(loadFixture());
  assert.deepEqual(a.cycles.map((c) => c.files), [
    ['py/shop/db.py', 'py/shop/models.py'],
    ['src/services/orderService.ts', 'src/services/userService.ts'],
    ['src/ui/App.tsx', 'src/ui/Cart.tsx'],
  ]);
  const edge = a.cycles[1].edges.find((e) => e.from === 'src/services/userService.ts');
  assert.equal(edge.line, 2); // points at the exact import line (used for diagnostics)
});

test('fixture: longest chain DP, metrics and unused files', () => {
  const a = analyze(loadFixture());
  assert.equal(a.stats.maxDepth, 7);
  assert.equal(a.longestChain[0], 'src/index.ts');
  assert.equal(a.longestChain.at(-1), 'src/utils/config.ts');
  const config = a.nodes.find((n) => n.id === 'src/utils/config.ts');
  assert.equal(config.instability, 0);       // only depended on -> maximally stable
  assert.equal(config.fanIn, 2);
  assert.deepEqual(a.orphans, ['py/shop/views.py', 'src/utils/legacyFormat.ts']);
});

test('type-only imports can be ignored', () => {
  const files = [{ path: 'a.ts', text: "import type { B } from './b';" }, { path: 'b.ts', text: "import { A } from './a';" }];
  assert.equal(analyze(files, { ignoreTypeOnly: false }).cycles.length, 1);
  assert.equal(analyze(files, { ignoreTypeOnly: true }).cycles.length, 0);
});

test('scales: 5,000-file chain + cycle analysed quickly without stack overflow', () => {
  const files = Array.from({ length: 5000 }, (_, i) => ({ path: `m${i}.js`, text: `import x from './m${(i + 1) % 5000}';` }));
  const t = Date.now();
  const a = analyze(files);
  assert.equal(a.cycles.length, 1);
  assert.equal(a.cycles[0].files.length, 5000);
  assert.ok(Date.now() - t < 2000);
});
