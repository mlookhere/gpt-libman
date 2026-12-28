import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ts = (() => {
  try { return require('typescript'); }
  catch { return require(path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'typescript')); }
})();

// Conservative whitespace/comment compaction for environments without Webpack.
// Do not rename properties, encode strings, or rewrite control flow (Chrome Web Store policy).
function compact(code) {
  const ast = ts.createSourceFile('bundle.js', code, ts.ScriptTarget.ES2022, true);
  const regexes = new Map();
  const visit = (node) => {
    if (ts.isRegularExpressionLiteral(node)) regexes.set(node.getStart(ast), node.end);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, true, ts.LanguageVariant.Standard, code);
  const output = [];
  const expressions = [];
  let previous = '', previousEnd = 0;
  for (let token; (token = scanner.scan()) !== ts.SyntaxKind.EndOfFileToken;) {
    const pos = scanner.getTokenPos();
    if (regexes.has(pos)) {
      const end = regexes.get(pos);
      scanner.setTextPos(end);
      token = ts.SyntaxKind.RegularExpressionLiteral;
    }
    if (expressions.length && token === ts.SyntaxKind.OpenBraceToken) expressions[expressions.length - 1]++;
    if (expressions.length && token === ts.SyntaxKind.CloseBraceToken) {
      if (expressions[expressions.length - 1]) expressions[expressions.length - 1]--;
      else {
        token = scanner.reScanTemplateToken(false);
        expressions.pop();
      }
    }
    const value = regexes.has(pos) ? code.slice(pos, regexes.get(pos)) : scanner.getTokenText();
    if (previous) {
      const last = previous.at(-1), first = value[0];
      const word = /[\w$\u0080-\uffff]/;
      const collision = (word.test(last) && word.test(first)) ||
        (last === '+' && first === '+') || (last === '-' && first === '-') ||
        (last === '/' && (first === '/' || first === '*')) ||
        (last === '*' && first === '/') || (last === '.' && first === '.') ||
        (last === '?' && first === '.') || (last === '<' && first === '!');
      const lineBreak = /^(?:return|throw|break|continue|yield)$/.test(previous) &&
        /\r|\n/.test(code.slice(previousEnd, pos));
      if (lineBreak) output.push('\n');
      else if (collision) output.push(' ');
    }
    output.push(value);
    previous = value;
    previousEnd = scanner.getTextPos();
    if (token === ts.SyntaxKind.TemplateHead || token === ts.SyntaxKind.TemplateMiddle) expressions.push(0);
  }
  return output.join('');
}

for (const name of ['background', 'content', 'page-hook']) {
  const file = `dist/${name}.js`;
  const input = await readFile(file, 'utf8');
  const output = compact(input);
  await writeFile(file, output);
  console.log(`${name}: ${input.length} -> ${output.length} bytes`);
}
