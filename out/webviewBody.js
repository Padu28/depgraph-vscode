"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BODY = void 0;
/** Webview markup. Kept free of `vscode` imports so scripts/preview.js can render the UI in a normal browser. */
exports.BODY = `
<div class="app">
  <header class="bar">
    <div class="title"><span class="logo">◆</span> Dependency Graph</div>
    <input id="search" placeholder="Find file…" spellcheck="false">
    <div class="toggles">
      <label><input type="checkbox" id="onlyCycles"> Cycles only</label>
      <label><input type="checkbox" id="showLabels" checked> Labels</label>
      <select id="colorBy"><option value="folder">Color: folder</option><option value="instability">Color: instability</option><option value="depth">Color: depth</option></select>
    </div>
    <button id="fit" title="Fit to screen">⤢</button>
    <button id="refresh" title="Re-analyse">⟳</button>
  </header>
  <main class="body">
    <div class="canvas-wrap"><canvas id="canvas"></canvas><div id="tip" class="tip" hidden></div>
      <div class="legend" id="legend"></div><div class="empty" id="empty" hidden>No JavaScript, TypeScript or Python files found.</div></div>
    <aside class="side">
      <section class="stats" id="stats"></section>
      <section><h3>Circular dependencies</h3><div id="cycles"></div></section>
      <section><h3>Longest dependency chain</h3><div id="chain"></div></section>
      <section><h3>Most depended-on</h3><div id="hubs"></div></section>
      <section><h3>Possibly unused files</h3><div id="orphans"></div></section>
      <section id="detail" hidden></section>
    </aside>
  </main>
</div>`;
//# sourceMappingURL=webviewBody.js.map