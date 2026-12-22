// backend/src/__tests__/helpers/undeclaredNames.js
// Имена в позиция на препратка, които не са декларирани НИКЪДЕ в модула и не са глобални за Node.
// ESTree AST (acorn). Без обхвати: хваща липсващ импорт или печатна грешка в име, не засенчване.
// КОПИЕ на bot/src/__tests__/helpers/undeclaredNames.js (пакетите не споделят код).

// Глобални имена, които СЪЩЕСТВУВАТ, но не са вграденият модул със същото име: уеб `crypto` няма
// createHmac/createHash — махнат `import crypto from "node:crypto"` иначе минава (ревю 3.18.2).
// Глобалният уеб crypto се пише изрично: `globalThis.crypto`.
const SHADOWED_BUILTINS = ["crypto"];

const NODE_GLOBALS = new Set([
  ...Object.getOwnPropertyNames(globalThis).filter((n) => !SHADOWED_BUILTINS.includes(n)),
  "require", "module", "exports", "__dirname", "__filename", "arguments", "undefined", "NaN", "Infinity",
]);

export function undeclaredNames(ast, src, extraGlobals = []) {
  const globals = new Set([...NODE_GLOBALS, ...extraGlobals]);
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
  const visit = (node, parent, key) => {
    if (!node || typeof node.type !== "string") return;
    switch (node.type) {
      case "ImportSpecifier": case "ImportDefaultSpecifier": case "ImportNamespaceSpecifier":
        declared.add(node.local.name); return;
      case "ExportNamedDeclaration":
        if (node.source) return; // `export { x } from "./y"` — x е от другия модул, не тук
        break;
      case "ExportAllDeclaration": return; // `export * as ns from "./y"` — ns е име на износ, не препратка
      case "ImportAttribute": return; // `with { type: "json" }` — type е ключ, не препратка
      case "VariableDeclarator": addPattern(node.id); break;
      case "FunctionDeclaration": case "FunctionExpression": case "ArrowFunctionExpression":
        if (node.id) declared.add(node.id.name);
        for (const p of node.params) addPattern(p);
        break;
      case "ClassDeclaration": case "ClassExpression": if (node.id) declared.add(node.id.name); break;
      case "CatchClause": addPattern(node.param); break;
      case "Identifier":
        if (isRef(parent, key)) refs.push(node);
        return;
    }
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (Array.isArray(v)) for (const c of v) visit(c, node, k);
      else if (v && typeof v === "object" && typeof v.type === "string") visit(v, node, k);
    }
  };
  visit(ast, null, null);
  const seen = new Set();
  const out = [];
  for (const r of refs) {
    if (declared.has(r.name) || globals.has(r.name) || seen.has(r.name)) continue;
    seen.add(r.name);
    out.push({ name: r.name, line: src.slice(0, r.start).split("\n").length });
  }
  return out;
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
