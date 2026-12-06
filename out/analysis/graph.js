"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyze = analyze;
/**
 * Dependency graph + analysis.
 *
 *  - Tarjan's algorithm (iterative)  -> strongly connected components = circular dependencies, O(V+E)
 *  - Condensation DAG + DP            -> longest dependency chain ("how deep does a change ripple?")
 *       depth[v] = 1 + max(depth[u] for u in deps(v))   computed in reverse topological order
 *  - Robert C. Martin's instability   -> I = Ce / (Ca + Ce)   (0 = stable core, 1 = leaf / volatile)
 *  - Layering for the layout          -> each node's layer = its depth in the DAG
 */
const parser_1 = require("./parser");
const resolver_1 = require("./resolver");
function analyze(files, opts = {}) {
    const t0 = Date.now();
    const resolver = new resolver_1.Resolver(files.map((f) => f.path));
    const edges = [];
    const unresolved = [];
    const externals = new Set();
    const loc = new Map();
    for (const f of files) {
        loc.set(f.path, f.text.split('\n').length);
        const seen = new Set();
        for (const ref of (0, parser_1.parseImports)(f.path, f.text)) {
            if (opts.ignoreTypeOnly && ref.typeOnly)
                continue;
            const r = resolver.resolve(f.path, ref.spec);
            if (r.kind === 'file') {
                if (r.path === f.path || seen.has(r.path))
                    continue;
                seen.add(r.path);
                edges.push({ from: f.path, to: r.path, line: ref.line, external: false, typeOnly: !!ref.typeOnly });
            }
            else if (r.kind === 'external') {
                externals.add(r.name);
                if (opts.includeExternal && !seen.has(`pkg:${r.name}`)) {
                    seen.add(`pkg:${r.name}`);
                    edges.push({ from: f.path, to: `pkg:${r.name}`, line: ref.line, external: true, typeOnly: !!ref.typeOnly });
                }
            }
            else {
                unresolved.push({ from: f.path, spec: r.spec, line: ref.line });
            }
        }
    }
    const ids = [...files.map((f) => f.path), ...(opts.includeExternal ? [...externals].map((e) => `pkg:${e}`) : [])];
    const index = new Map(ids.map((id, i) => [id, i]));
    const adj = ids.map(() => []);
    for (const e of edges)
        adj[index.get(e.from)].push(index.get(e.to));
    // ---------- Tarjan SCC (iterative, so deep graphs don't overflow the stack) ----------
    const n = ids.length;
    const idx = new Int32Array(n).fill(-1);
    const low = new Int32Array(n);
    const onStack = new Uint8Array(n);
    const comp = new Int32Array(n).fill(-1);
    const stack = [];
    const comps = [];
    let counter = 0;
    for (let s = 0; s < n; s++) {
        if (idx[s] !== -1)
            continue;
        const work = [[s, 0]];
        idx[s] = low[s] = counter++;
        stack.push(s);
        onStack[s] = 1;
        while (work.length) {
            const top = work[work.length - 1];
            const v = top[0];
            if (top[1] < adj[v].length) {
                const w = adj[v][top[1]++];
                if (idx[w] === -1) {
                    idx[w] = low[w] = counter++;
                    stack.push(w);
                    onStack[w] = 1;
                    work.push([w, 0]);
                }
                else if (onStack[w]) {
                    low[v] = Math.min(low[v], idx[w]);
                }
            }
            else {
                work.pop();
                if (work.length) {
                    const p = work[work.length - 1][0];
                    low[p] = Math.min(low[p], low[v]);
                }
                if (low[v] === idx[v]) {
                    const c = [];
                    let w;
                    do {
                        w = stack.pop();
                        onStack[w] = 0;
                        comp[w] = comps.length;
                        c.push(w);
                    } while (w !== v);
                    comps.push(c);
                }
            }
        }
    }
    // Tarjan emits components in reverse topological order (a component is emitted after
    // everything it depends on) – exactly the order the depth DP needs.
    // ---------- DP: longest dependency chain on the condensation DAG ----------
    const compDepth = new Int32Array(comps.length);
    const compNext = new Int32Array(comps.length).fill(-1);
    for (let c = 0; c < comps.length; c++) {
        let best = 0, via = -1;
        for (const v of comps[c])
            for (const w of adj[v]) {
                const cw = comp[w];
                if (cw !== c && compDepth[cw] > best) {
                    best = compDepth[cw];
                    via = w;
                }
            }
        compDepth[c] = best + 1;
        compNext[c] = via;
    }
    // ---------- metrics ----------
    const fanIn = new Int32Array(n);
    for (const list of adj)
        for (const w of list)
            fanIn[w]++;
    const cycles = [];
    const cycleOf = new Int32Array(n).fill(-1);
    for (const c of comps) {
        if (c.length < 2)
            continue;
        const members = new Set(c.map((i) => ids[i]));
        c.forEach((i) => (cycleOf[i] = cycles.length));
        cycles.push({
            files: [...members].sort(),
            edges: edges.filter((e) => members.has(e.from) && members.has(e.to)),
        });
    }
    const nodes = ids.map((id, i) => {
        const external = id.startsWith('pkg:');
        const ce = adj[i].length;
        const ca = fanIn[i];
        return {
            id, external,
            label: external ? id.slice(4) : id.split('/').pop(),
            folder: external ? '(packages)' : id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '.',
            fanIn: ca, fanOut: ce,
            instability: ca + ce ? +(ce / (ca + ce)).toFixed(2) : 0,
            depth: compDepth[comp[i]], cycle: cycleOf[i], loc: loc.get(id) ?? 0,
        };
    });
    // reconstruct the longest chain from the deepest node
    let start = -1;
    for (let i = 0; i < n; i++)
        if (!nodes[i].external && (start < 0 || nodes[i].depth > nodes[start].depth))
            start = i;
    const longestChain = [];
    for (let v = start, guard = 0; v >= 0 && guard < n; guard++) {
        longestChain.push(ids[v]);
        v = compNext[comp[v]];
    }
    const isEntry = (p) => /(^|\/)(index|main|app|server|extension|__main__|__init__|manage|setup|cli|conftest)\.\w+$/.test(p) || /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\./.test(p);
    const orphans = nodes.filter((x) => !x.external && x.fanIn === 0 && !isEntry(x.id)).map((x) => x.id).sort();
    return {
        nodes, edges, cycles, longestChain, orphans, unresolved,
        stats: {
            files: files.length, edges: edges.filter((e) => !e.external).length, externalPackages: externals.size,
            cycles: cycles.length, maxDepth: start >= 0 ? nodes[start].depth : 0, ms: Date.now() - t0,
        },
    };
}
//# sourceMappingURL=graph.js.map