"use strict";
/**
 * Import extraction for JavaScript/TypeScript and Python.
 *
 * Regex-based on purpose: it is ~100x faster than building a full AST, tolerant of syntax
 * errors in files being edited, and good enough for dependency graphs. Comments and string
 * contents are stripped first so commented-out imports are not counted.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PY_EXT = exports.JS_EXT = void 0;
exports.languageOf = languageOf;
exports.parseJsImports = parseJsImports;
exports.parsePyImports = parsePyImports;
exports.parseImports = parseImports;
exports.JS_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];
exports.PY_EXT = ['.py'];
function languageOf(path) {
    const lower = path.toLowerCase();
    if (exports.JS_EXT.some((e) => lower.endsWith(e)))
        return 'js';
    if (exports.PY_EXT.some((e) => lower.endsWith(e)))
        return 'py';
    return null;
}
/** Replace comments with spaces (keeping newlines so line numbers stay correct). */
function stripJsComments(src) {
    let out = '';
    let i = 0;
    const n = src.length;
    while (i < n) {
        const c = src[i];
        const d = src[i + 1];
        if (c === '/' && d === '/') {
            while (i < n && src[i] !== '\n') {
                out += ' ';
                i++;
            }
        }
        else if (c === '/' && d === '*') {
            out += '  ';
            i += 2;
            while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
                out += src[i] === '\n' ? '\n' : ' ';
                i++;
            }
            out += '  ';
            i += 2;
        }
        else if (c === '"' || c === "'" || c === '`') {
            // keep string literals (import specifiers live in them) but skip over escapes
            const q = c;
            out += c;
            i++;
            while (i < n && src[i] !== q) {
                if (src[i] === '\\') {
                    out += src[i] + (src[i + 1] ?? '');
                    i += 2;
                    continue;
                }
                if (q !== '`' && src[i] === '\n')
                    break;
                out += src[i];
                i++;
            }
            if (i < n) {
                out += src[i];
                i++;
            }
        }
        else {
            out += c;
            i++;
        }
    }
    return out;
}
const lineAt = (text, index) => {
    let line = 1;
    for (let i = 0; i < index; i++)
        if (text.charCodeAt(i) === 10)
            line++;
    return line;
};
function parseJsImports(source) {
    const text = stripJsComments(source);
    const refs = [];
    const patterns = [
        // import x from 'a'; import {a, b} from "a"; import type {T} from 'a'; import 'a';
        [/(?:^|[;\n}])\s*import\s+(type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"'\n]+)["']/g, 'static'],
        // export * from 'a'; export {x} from 'a'
        [/(?:^|[;\n}])\s*export\s+(type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s+["']([^"'\n]+)["']/g, 'reexport'],
        // import('a')
        [/\bimport\(\s*()["'`]([^"'`\n]+)["'`]\s*\)/g, 'dynamic'],
        // require('a')
        [/\brequire\(\s*()["']([^"'\n]+)["']\s*\)/g, 'require'],
    ];
    for (const [re, kind] of patterns) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) {
            const spec = m[2];
            const at = m.index + m[0].lastIndexOf(spec);
            refs.push({ spec, line: lineAt(text, at), kind, typeOnly: Boolean(m[1]) });
        }
    }
    return refs.sort((a, b) => a.line - b.line);
}
function parsePyImports(source) {
    const refs = [];
    const lines = source.split(/\r?\n/);
    let inString = null;
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i];
        // skip docstrings / multi-line strings
        const triple = line.match(/("""|''')/g);
        if (inString) {
            if (triple && triple.includes(inString))
                inString = null;
            continue;
        }
        if (triple && triple.length % 2 === 1) {
            inString = triple[0];
            continue;
        }
        line = line.replace(/#.*$/, '');
        let m = line.match(/^\s*from\s+(\.*[\w.]*)\s+import\s+(.+)$/);
        if (m) {
            const base = m[1];
            if (/^\.+$/.test(base)) {
                // from . import a, b  -> each name may be a submodule
                for (const name of m[2].replace(/[()]/g, '').split(',')) {
                    const n = name.trim().split(/\s+as\s+/)[0];
                    if (n && n !== '*' && n !== '\\')
                        refs.push({ spec: base + n, line: i + 1, kind: 'python' });
                }
            }
            else {
                refs.push({ spec: base, line: i + 1, kind: 'python' });
            }
            continue;
        }
        m = line.match(/^\s*import\s+(.+)$/);
        if (m) {
            for (const part of m[1].split(',')) {
                const mod = part.trim().split(/\s+as\s+/)[0];
                if (/^[\w.]+$/.test(mod))
                    refs.push({ spec: mod, line: i + 1, kind: 'python' });
            }
        }
    }
    return refs;
}
function parseImports(path, source) {
    const lang = languageOf(path);
    if (lang === 'js')
        return parseJsImports(source);
    if (lang === 'py')
        return parsePyImports(source);
    return [];
}
//# sourceMappingURL=parser.js.map