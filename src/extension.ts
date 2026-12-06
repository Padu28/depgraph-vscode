import * as vscode from 'vscode';
import { analyze, Analysis, SourceFile } from './analysis/graph';
import { GraphPanel } from './panel';

const GLOB = '**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,py}';
const DEFAULT_EXCLUDE = '**/{node_modules,dist,out,build,.git,.next,coverage,__pycache__,.venv,venv,site-packages}/**';

let latest: Analysis | undefined;
let root: vscode.Uri | undefined;
let status: vscode.StatusBarItem;
let diagnostics: vscode.DiagnosticCollection;
let running: Promise<Analysis | undefined> | undefined;

export function activate(context: vscode.ExtensionContext) {
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = 'depgraph.show';
  status.tooltip = 'DepGraph: open the dependency graph';
  diagnostics = vscode.languages.createDiagnosticCollection('depgraph');
  context.subscriptions.push(status, diagnostics);

  context.subscriptions.push(
    vscode.commands.registerCommand('depgraph.show', async () => {
      const a = await refresh(true);
      if (a && root) GraphPanel.show(context.extensionUri, a, root, () => refresh(true));
    }),
    vscode.commands.registerCommand('depgraph.focusCurrent', async () => {
      const editor = vscode.window.activeTextEditor;
      const a = latest ?? (await refresh(true));
      if (!a || !root || !editor) return;
      const rel = vscode.workspace.asRelativePath(editor.document.uri, false).replace(/\\/g, '/');
      GraphPanel.show(context.extensionUri, a, root, () => refresh(true));
      GraphPanel.current?.focus(rel);
    }),
    vscode.commands.registerCommand('depgraph.refresh', () => refresh(true)),
  );

  // Re-analyse (debounced) when source files change.
  let timer: NodeJS.Timeout | undefined;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => refresh(false), 800); };
  const watcher = vscode.workspace.createFileSystemWatcher(GLOB);
  watcher.onDidChange(schedule); watcher.onDidCreate(schedule); watcher.onDidDelete(schedule);
  context.subscriptions.push(watcher, vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration('depgraph') && schedule()));

  if (vscode.workspace.workspaceFolders?.length) refresh(false);
}

export function deactivate() { /* disposables are cleaned up via context.subscriptions */ }

async function refresh(showProgress: boolean): Promise<Analysis | undefined> {
  if (running) return running;
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    if (showProgress) vscode.window.showWarningMessage('DepGraph: open a folder first.');
    return undefined;
  }
  root = folder.uri;
  const work = async (): Promise<Analysis> => {
    const cfg = vscode.workspace.getConfiguration('depgraph');
    const exclude = [DEFAULT_EXCLUDE, ...cfg.get<string[]>('exclude', [])].join(',');
    const max = cfg.get<number>('maxFiles', 5000);
    const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, GLOB), `{${exclude}}`, max);
    const decoder = new TextDecoder();
    // Read files in parallel batches – much faster than one by one on large repos.
    const files: SourceFile[] = [];
    for (let i = 0; i < uris.length; i += 64) {
      const batch = await Promise.all(uris.slice(i, i + 64).map(async (u: vscode.Uri) => {
        const bytes = await vscode.workspace.fs.readFile(u);
        if (bytes.byteLength > 1_000_000) return undefined; // skip generated/minified files
        return { path: vscode.workspace.asRelativePath(u, false).replace(/\\/g, '/'), text: decoder.decode(bytes) };
      }));
      files.push(...(batch.filter(Boolean) as SourceFile[]));
    }
    return analyze(files, { includeExternal: cfg.get<boolean>('showExternalPackages', false), ignoreTypeOnly: cfg.get<boolean>('ignoreTypeOnlyImports', true) });
  };

  running = (async () => {
    try {
      const a = showProgress
        ? await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'DepGraph: analysing imports…' }, work)
        : await work();
      latest = a;
      updateStatus(a);
      publishDiagnostics(a);
      GraphPanel.current?.update(a);
      return a;
    } catch (err) {
      vscode.window.showErrorMessage(`DepGraph failed: ${(err as Error).message}`);
      return undefined;
    } finally {
      running = undefined;
    }
  })();
  return running;
}

function updateStatus(a: Analysis) {
  status.text = a.stats.cycles ? `$(warning) ${a.stats.cycles} import cycle${a.stats.cycles > 1 ? 's' : ''}` : `$(type-hierarchy) ${a.stats.files} files`;
  status.backgroundColor = a.stats.cycles ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  status.show();
}

/** Put a warning on every import line that participates in a cycle – shows up in the Problems panel. */
function publishDiagnostics(a: Analysis) {
  diagnostics.clear();
  if (!root || !vscode.workspace.getConfiguration('depgraph').get<boolean>('reportCycles', true)) return;
  const byFile = new Map<string, vscode.Diagnostic[]>();
  a.cycles.forEach((c, i) => {
    for (const e of c.edges) {
      const range = new vscode.Range(e.line - 1, 0, e.line - 1, 200);
      const d = new vscode.Diagnostic(range,
        `Circular import: ${e.from} → ${e.to} (cycle #${i + 1}: ${c.files.length} files – ${c.files.map((f) => f.split('/').pop()).join(' ↔ ')})`,
        vscode.DiagnosticSeverity.Warning);
      d.source = 'DepGraph';
      d.code = 'circular-import';
      const list = byFile.get(e.from) ?? [];
      list.push(d);
      byFile.set(e.from, list);
    }
  });
  for (const [file, list] of byFile) diagnostics.set(vscode.Uri.joinPath(root, file), list);
}
