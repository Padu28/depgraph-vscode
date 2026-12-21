# ◆ DepGraph: dependency graph and cycle finder for VS Code

![ci](https://github.com/Padu28/depgraph-vscode/actions/workflows/ci.yml/badge.svg)

DepGraph is a VS Code extension that maps every import in a JavaScript, TypeScript or Python workspace into an **interactive graph**.
It finds **circular dependencies** with Tarjan's algorithm, computes the **longest dependency chain** with dynamic programming on the condensed DAG, and points out the files everything depends on and the files nothing uses.
Circular imports also show up as warnings in the **Problems** panel, on the exact import line.

![screenshot](docs/screenshot.png)

| Focusing a circular dependency | Coloured by module instability |
|---|---|
| ![Focusing a circular dependency](docs/cycle-focus.png) | ![Coloured by module instability](docs/instability.png) |

## ✨ Features

- **Interactive graph** (canvas plus a force-directed layout, with no libraries). You can zoom, pan and drag nodes. Hovering shows metrics, clicking highlights a file's imports and importers, and **double-clicking opens the file**.
- **Circular dependency detection.** It uses Tarjan's strongly connected components algorithm (iterative, O(V+E)). Each cycle lists the exact import lines, and the editor shows a warning in the **Problems panel** with a status bar badge.
- **Longest dependency chain.** A DP on the SCC condensation, `depth[v] = 1 + max(depth[deps])`, answers "how far can a change ripple?"
- **Architecture metrics.** It shows fan-in, fan-out and Robert C. Martin's **instability** `I = Ce / (Ca + Ce)`. You can color nodes by folder, instability or depth.
- **Hubs and dead code.** It lists the most depended-on files and the files that nothing imports (likely unused).
- **Understands real projects:**
  - ES imports and re-exports, `require`, dynamic `import()`
  - `import type`, which it ignores by default since it creates no runtime dependency
  - `./x.js` → `x.ts` mapping, `index` files, and `@/` and `~/` aliases
  - Python relative and absolute imports and package roots
  - Commented-out imports and docstrings are skipped
- **Live.** It re-analyses automatically (debounced) when files change. Files are read in parallel batches, and node_modules, dist and venv are excluded.
- **Fast.** The 20-file fixture takes 2 ms, and a synthetic 5,000-file cycle finishes in well under a second (covered by a test).

## 🚀 Run it

```bash
git clone https://github.com/Padu28/depgraph-vscode.git
cd depgraph-vscode
npm install          # typescript + @types/vscode
npm run compile
```
Open this folder in VS Code and press **F5**. A new VS Code window opens on `test/fixture` (a sample project with 3 planted cycles).
Then run **DepGraph: Show Dependency Graph** from the Command Palette (Ctrl+Shift+P), or click the status-bar badge.
To use it on your own projects, open any folder in that window.

The `out/` folder is already compiled, so pressing F5 works even before `npm install`.

```bash
npm test                        # 7 tests on the analysis core
node scripts/preview.js [dir]   # renders the graph UI to preview.html for any folder, no VS Code needed
npm run package                 # build a .vsix (uses @vscode/vsce) to install or publish on the Marketplace
```

**Settings:** `depgraph.exclude`, `depgraph.maxFiles`, `depgraph.showExternalPackages`, `depgraph.ignoreTypeOnlyImports`, `depgraph.reportCycles`.

## 🏗 Architecture

```mermaid
flowchart LR
  W[workspace.findFiles<br/>+ parallel reads] --> P[parser.ts<br/>JS/TS + Python imports]
  P --> R[resolver.ts<br/>paths · index · aliases · packages]
  R --> G[graph.ts<br/>Tarjan SCC · DAG DP · metrics]
  G --> D[Problems panel<br/>cycle warnings]
  G --> S[Status bar badge]
  G -->|postMessage| V[Webview<br/>canvas graph]
  V -->|open file / refresh| E[extension.ts]
  FSW[FileSystemWatcher] -->|debounced| W
```

The analysis core (`src/analysis/*`) has **no VS Code dependency**, so it can be unit-tested with plain Node and reused in a CLI or CI check.

### Algorithms (interview talking points)
- **Tarjan's SCC**, written iteratively with an explicit stack so a 5,000-deep import chain doesn't overflow the JS call stack. It also emits components in *reverse topological order*, which is exactly the order the depth DP needs, so no separate topological sort is required.
- **Longest path in a DAG** is NP-hard on general graphs but O(V+E) on a DAG. Collapsing each cycle into one node makes the graph a DAG. The chain is rebuilt from stored `next` pointers.
- **Regex vs AST parsing:** regex is about 100× faster, tolerates half-written code while you type, and is good enough for import extraction. A comment-stripping pre-pass avoids false positives.
- **Security:** the webview uses a strict Content-Security-Policy with a nonce-only script, and local resources are restricted to `media/`.

## 📄 Resume bullets
- Built and packaged a **VS Code extension in TypeScript** that visualizes JS/TS/Python import graphs in an interactive webview and reports circular imports in the Problems panel.
- Implemented **iterative Tarjan SCC** for cycle detection and a **DP over the condensation DAG** for the longest dependency chain, plus fan-in, fan-out and instability metrics. It analyses 5,000 files in under a second.
- Designed a VS Code-independent analysis core with **7 unit tests**, live re-analysis through file watchers, and a strict CSP for the webview.

## 🗂 Structure
```
src/extension.ts        activation, commands, watcher, diagnostics, status bar
src/panel.ts            webview panel + messaging
src/webviewBody.ts      webview markup
src/analysis/parser.ts  import extraction (JS/TS + Python)
src/analysis/resolver.ts  specifier → file resolution
src/analysis/graph.ts   Tarjan SCC, DAG DP, metrics, orphans
media/                  graph.js (canvas UI), graph.css, icons
test/                   node:test suite + fixture project with planted cycles
scripts/preview.js      browser preview of the UI
out/                    compiled JavaScript (ready to run)
```
