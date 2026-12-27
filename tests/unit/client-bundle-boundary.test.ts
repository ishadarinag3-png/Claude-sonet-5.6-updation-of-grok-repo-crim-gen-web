import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const HEAVY = /^lib\/(legal-data|curriculum-phase03|academic-phases\/(registry|ac\d+-phase\d+))\.ts$/;

/** Static imports that survive compilation: type-only imports and `import()` are excluded. */
function staticImports(file: string): { isClient: boolean; files: string[] } {
  const source = readFileSync(path.join(ROOT, file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
  });
  const output = ts.createSourceFile('out.jsx', outputText, ts.ScriptTarget.ESNext);
  const files: string[] = [];
  for (const node of output.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const spec = node.moduleSpecifier.text;
    if (!spec.startsWith('.') && !spec.startsWith('@/')) continue;
    const base = spec.startsWith('@/') ? spec.slice(2) : path.join(path.dirname(file), spec);
    const found = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
      .map((ext) => base + ext)
      .find((candidate) => existsSync(path.join(ROOT, candidate)) && statSync(path.join(ROOT, candidate)).isFile());
    if (found && /\.tsx?$/.test(found)) files.push(found);
  }
  return { isClient: /^\s*['"]use client['"]/.test(source), files };
}

describe('browser bundles do not statically include bulk course content', () => {
  it('no page or layout reaches a heavy content module through client code', () => {
    const entries = (readdirSync(path.join(ROOT, 'app'), { recursive: true }) as string[])
      .filter((file) => /(^|\/)(page|layout)\.tsx$/.test(file))
      .map((file) => `app/${file}`);
    const queue = entries.map((file) => ({ file, inClient: false, trail: file }));
    const seen = new Set<string>();
    const leaks = new Map<string, string>();

    for (let item = queue.pop(); item; item = queue.pop()) {
      const { isClient, files } = staticImports(item.file);
      const inClient = item.inClient || isClient;
      for (const next of files) {
        const trail = `${item.trail} -> ${next}`;
        if (inClient && HEAVY.test(next)) {
          leaks.set(`${item.file} -> ${next}`, trail);
          continue;
        }
        const key = `${inClient}:${next}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ file: next, inClient, trail });
      }
    }

    assert.deepEqual([...leaks.keys()].sort(), []);
  });
});
