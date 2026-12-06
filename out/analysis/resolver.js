"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Resolver = void 0;
exports.normalize = normalize;
/**
 * Resolves import specifiers to project files (posix paths relative to the workspace root).
 * Anything that does not resolve to a project file is an external package.
 */
const parser_1 = require("./parser");
const dirname = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
/** Normalise "a/b/../c/./d" -> "a/c/d". Returns null if it climbs above the root. */
function normalize(path) {
    const out = [];
    for (const part of path.split('/')) {
        if (!part || part === '.')
            continue;
        if (part === '..') {
            if (!out.length)
                return null;
            out.pop();
        }
        else
            out.push(part);
    }
    return out.join('/');
}
class Resolver {
    aliases;
    files;
    pyRoots;
    constructor(files, aliases = { '@/': 'src/', '~/': 'src/' }) {
        this.aliases = aliases;
        this.files = new Set(files);
        // Python source roots: the workspace root, plus "src/" layouts.
        // Also any folder that contains a top-level package (pkg/__init__.py whose parent is not a package).
        const roots = new Set(['']);
        for (const f of this.files) {
            if (f.startsWith('src/') && f.endsWith('.py'))
                roots.add('src');
            if (f.endsWith('/__init__.py')) {
                const parent = dirname(dirname(f));
                if (!this.files.has(parent ? `${parent}/__init__.py` : '__init__.py'))
                    roots.add(parent);
            }
        }
        this.pyRoots = [...roots];
    }
    resolve(from, spec) {
        return (0, parser_1.languageOf)(from) === 'py' ? this.resolvePy(from, spec) : this.resolveJs(from, spec);
    }
    tryJs(base) {
        if (this.files.has(base))
            return base;
        // TS ESM style: "./util.js" actually points at util.ts
        const noExt = base.replace(/\.(m|c)?jsx?$/, '');
        for (const ext of parser_1.JS_EXT)
            if (this.files.has(noExt + ext))
                return noExt + ext;
        for (const ext of parser_1.JS_EXT)
            if (this.files.has(`${base}/index${ext}`))
                return `${base}/index${ext}`;
        return null;
    }
    resolveJs(from, spec) {
        let target = null;
        if (spec.startsWith('.') || spec.startsWith('/')) {
            target = normalize(spec.startsWith('/') ? spec : `${dirname(from)}/${spec}`);
        }
        else {
            for (const [prefix, dir] of Object.entries(this.aliases)) {
                if (spec.startsWith(prefix)) {
                    target = normalize(dir + spec.slice(prefix.length));
                    break;
                }
            }
        }
        if (target !== null) {
            const hit = this.tryJs(target);
            if (hit)
                return { kind: 'file', path: hit };
            if (spec.startsWith('.'))
                return { kind: 'unresolved', spec };
        }
        const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        return { kind: 'external', name: name.replace(/^node:/, 'node:') };
    }
    tryPy(dir, parts) {
        // longest match first: "a.b.c" may be module a/b/c.py, package a/b/c/, or a/b.py exporting c
        for (let k = parts.length; k >= 1; k--) {
            const p = [dir, ...parts.slice(0, k)].filter(Boolean).join('/');
            if (this.files.has(`${p}.py`))
                return `${p}.py`;
            if (this.files.has(`${p}/__init__.py`))
                return `${p}/__init__.py`;
        }
        return null;
    }
    resolvePy(from, spec) {
        const dots = spec.match(/^\.*/)[0].length;
        const parts = spec.slice(dots).split('.').filter(Boolean);
        if (dots > 0) {
            let dir = dirname(from);
            for (let i = 1; i < dots; i++)
                dir = dirname(dir);
            const hit = parts.length ? this.tryPy(dir, parts) : (this.files.has(`${dir}/__init__.py`) ? `${dir}/__init__.py` : null);
            return hit ? { kind: 'file', path: hit } : { kind: 'unresolved', spec };
        }
        for (const root of this.pyRoots) {
            const hit = this.tryPy(root, parts);
            if (hit)
                return { kind: 'file', path: hit };
        }
        return { kind: 'external', name: parts[0] };
    }
}
exports.Resolver = Resolver;
//# sourceMappingURL=resolver.js.map