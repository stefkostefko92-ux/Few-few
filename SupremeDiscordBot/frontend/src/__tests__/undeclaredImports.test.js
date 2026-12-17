// frontend/src/__tests__/undeclaredImports.test.js
// 3.18.2 — ЛИПСВАЩ ИМПОРТ, през AST. В бота `color: INFO` живя месец без импорт и всеки DM формуляр
// падаше (formSession.js). Тук вече има лексикален гейт само за JSX компоненти (jsxIdentifiers.test.js);
// този хваща и обикновените имена: хук, константа, функция.
//
// Без списък с глобалните имена на браузъра (window, document…, стотици): флагва се име, което НЕ е
// декларирано никъде във файла, а Е експортирано от наш модул в src/ или от пряка зависимост
// (react, react-router-dom…), или е default/namespace импорт от наш модул в друг файл (`api`).
// Точно това е формата на дефекта — експортът съществува, импортът липсва.
// Парсер: rolldown/parseAst (идва с Vite 8, разбира JSX).
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(import.meta.url);
const { parseAst } = await import(pathToFileURL(req.resolve("rolldown/parseAst")).href);
const parse = (src, file) => parseAst(src, { lang: file.endsWith(".jsx") ? "jsx" : "js" });

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === "__tests__" || name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(m?js|jsx)$/.test(name)) out.push(p);
  }
  return out;
}

function walk(node, fn, parent = null, key = null) {
  if (!node || typeof node.type !== "string") return;
  if (fn(node, parent, key) === false) return;
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (Array.isArray(v)) for (const c of v) walk(c, fn, node, k);
    else if (v && typeof v === "object" && typeof v.type === "string") walk(v, fn, node, k);
  }
}

function declaredAndRefs(ast) {
  const declared = new Set();
  const refs = [];
  const addPattern = (p) => {
    if (!p) return;
    if (p.type === "Identifier") declared.add(p.name);
    else if (p.type === "ObjectPattern") for (const pr of p.properties) addPattern(pr.type === "RestElement" ? pr.argument : pr.value);
    else if (p.type === "ArrayPattern") for (const el of p.elements) addPattern(el);
    else if (p.type === "RestElement") addPattern(p.argument);
    else if (p.type === "AssignmentPattern") addPattern(p.left);
  };
  walk(ast, (n, parent, key) => {
    switch (n.type) {
      case "ImportSpecifier": case "ImportDefaultSpecifier": case "ImportNamespaceSpecifier": declared.add(n.local.name); return false;
      case "ExportNamedDeclaration": if (n.source) return false; break;
      case "VariableDeclarator": addPattern(n.id); break;
      case "FunctionDeclaration": case "FunctionExpression": case "ArrowFunctionExpression":
        if (n.id) declared.add(n.id.name); for (const p of n.params) addPattern(p); break;
      case "ClassDeclaration": case "ClassExpression": if (n.id) declared.add(n.id.name); break;
      case "CatchClause": addPattern(n.param); break;
      case "Identifier": if (isRef(parent, key)) refs.push(n); return false;
      case "JSXIdentifier":
        if ((key === "name" && /^JSX(Opening|Closing)Element$/.test(parent.type) && /^[A-Z]/.test(n.name)) ||
            (key === "object" && parent.type === "JSXMemberExpression")) refs.push(n);
        return false;
    }
  });
  return { declared, refs };
}

function isRef(parent, key) {
  if (!parent) return true;
  switch (parent.type) {
    case "MemberExpression": return key === "object" || parent.computed;
    case "Property": return key === "value" || parent.computed;
    case "MethodDefinition": case "PropertyDefinition": return key !== "key" || parent.computed;
    case "LabeledStatement": case "BreakStatement": case "ContinueStatement": case "MetaProperty": return false;
    case "ExportSpecifier": return key === "local";
    default: return true;
  }
}

/** Имената, които модулът изнася с име (export const/function/class, export { … }). */
function exportedNames(ast) {
  const out = new Set();
  for (const s of ast.body) {
    if (s.type !== "ExportNamedDeclaration") continue;
    if (s.declaration?.id) out.add(s.declaration.id.name);
    for (const d of s.declaration?.declarations || []) if (d.id?.type === "Identifier") out.add(d.id.name);
    for (const sp of s.specifiers || []) out.add(sp.exported.name ?? sp.exported.value);
  }
  return out;
}

/**
 * Ревю 3.18.2 (Кодаджията, мутация): default и namespace импортите от НАШИ модули (`import api from
 * "../api"`) нямат име в износа — модулът изнася `default`. Затова тук името идва от страната на
 * импорта: щом някой файл в src/ импортира `api` от относителен път, `api` е име на наш модул и
 * файл, който го ползва без импорт, се флагва.
 */
function localModuleBindings(ast) {
  const out = new Set();
  for (const s of ast.body) {
    if (s.type !== "ImportDeclaration" || !String(s.source.value).startsWith(".")) continue;
    for (const sp of s.specifiers) if (sp.type !== "ImportSpecifier") out.add(sp.local.name);
  }
  return out;
}

/** all: [{ f, src, ast }]; depExports: имената, изнесени от преките зависимости. */
function missingImports(all, depExports = []) {
  const exported = new Set(depExports);
  for (const x of all) {
    for (const n of exportedNames(x.ast)) exported.add(n);
    for (const n of localModuleBindings(x.ast)) exported.add(n);
  }
  const hits = [];
  for (const x of all) {
    const { declared, refs } = declaredAndRefs(x.ast);
    const seen = new Set();
    for (const r of refs) {
      if (declared.has(r.name) || !exported.has(r.name) || seen.has(r.name)) continue;
      seen.add(r.name);
      hits.push(`${relative(SRC, x.f)}:${x.src.slice(0, r.start).split("\n").length} ${r.name}`);
    }
  }
  return { hits, exported };
}

const pkg = JSON.parse(readFileSync(join(SRC, "..", "package.json"), "utf8"));
const mod = (rel, src) => ({ f: join(SRC, rel), src, ast: parse(src, rel) });

describe("няма липсващ импорт (frontend/src)", () => {
  it("помощникът хваща име, изнесено от друг модул, но неимпортирано тук", () => {
    const ast = parse(`import { A } from "./a.js";\nexport function F() { const [x] = useState(0); return <A b={x} c={INFO} />; }`, "x.jsx");
    const { declared, refs } = declaredAndRefs(ast);
    const missing = refs.filter((r) => !declared.has(r.name)).map((r) => r.name);
    expect(missing).toEqual(["useState", "INFO"]);
  });

  it("махнат default импорт от наш модул (`import api from \"../api\"`) се хваща", () => {
    const { hits } = missingImports([
      mod("api/index.js", `const api = { get: () => 1 };\nexport default api;`),
      mod("components/A.jsx", `import api from "../api";\nexport function A() { return api.get("/a"); }`),
      mod("components/B.jsx", `export function B() {\n  return api.get("/b");\n}`),
    ]);
    expect(hits).toEqual(["components/B.jsx:2 api"]);
  });

  it("всеки модул в src/", async () => {
    const all = files(SRC).map((f) => ({ f, src: readFileSync(f, "utf8") }));
    for (const x of all) x.ast = parse(x.src, x.f);
    const depExports = [];
    for (const dep of Object.keys(pkg.dependencies || {})) {
      if (dep.startsWith("@fontsource/")) continue; // само CSS
      try { for (const n of Object.keys(await import(dep))) if (n !== "default") depExports.push(n); } catch { /* без ESM вход в Node */ }
    }
    const { hits, exported } = missingImports(all, depExports);
    expect(hits).toEqual([]);
    expect(exported.size).toBeGreaterThan(100); // наистина са прочетени износите
  });
});
