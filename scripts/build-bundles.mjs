import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const ts = (() => {
  try { return require("typescript"); }
  catch {
    const globalModules = execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
    return require(path.join(globalModules, "typescript"));
  }
})();

const roots = ["background", "content", "page-hook"];

async function collect(id, modules) {
  if (modules.has(id)) return;
  const source = await readFile(`${id}.ts`, "utf8");
  const dependencies = [...source.matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)]
    .map((match) => path.posix.normalize(path.posix.join(path.posix.dirname(id), match[1])));
  const result = ts.transpileModule(source, {
    fileName: `${id}.ts`,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      removeComments: true,
      sourceMap: false,
      inlineSourceMap: false
    }
  });
  modules.set(id, result.outputText);
  for (const dep of dependencies) await collect(dep, modules);
}

await mkdir("dist", { recursive: true });
for (const entry of roots) {
  const modules = new Map();
  await collect(`src/${entry}`, modules);
  const factories = [...modules.entries()].map(([id, code]) =>
    `${JSON.stringify(id)}: function(module, exports, require) {\n${code}\n}`);
  const output = `(function() {\n"use strict";\nconst factories = {\n${factories.join(",\n")}\n};\n` +
    `const cache = Object.create(null);\n` +
    `function load(id) {\n  if (cache[id]) return cache[id].exports;\n` +
    `  const factory = factories[id];\n  if (!factory) throw new Error("Missing module: " + id);\n` +
    `  const module = { exports: {} };\n  cache[id] = module;\n` +
    `  factory(module, module.exports, function(request) {\n` +
    `    const parts = id.split("/");\n    parts.pop();\n` +
    `    for (const segment of request.split("/")) {\n` +
    `      if (segment === "..") parts.pop();\n` +
    `      else if (segment !== ".") parts.push(segment);\n` +
    `    }\n    return load(parts.join("/"));\n` +
    `  });\n  return module.exports;\n}\nload("src/${entry}");\n})();\n`;
  await writeFile(`dist/${entry}.js`, output);
  console.log(`Built ${entry}.js (${modules.size} local modules)`);
}
