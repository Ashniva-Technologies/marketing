/**
 * Calculated fields: arithmetic over measures, like "{revenue} / {spend}". Parsed here and worked out on the rows the
 * database already added up, so a formula never reaches SQL.
 *
 * Grammar: number | {name} | ( expr ) | -expr | expr (+ - * /) expr.
 */
export const MAX_EXPR_LENGTH = 200;
const MAX_DEPTH = 10;

type Node = { t: "num"; v: number } | { t: "ref"; name: string } | { t: "neg"; a: Node } | { t: "bin"; op: "+" | "-" | "*" | "/"; a: Node; b: Node };

export class ExprError extends Error {}

type Token = { k: "num"; v: number } | { k: "ref"; v: string } | { k: "op"; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === " " || c === "\t") i++;
    else if ("+-*/()".includes(c)) out.push({ k: "op", v: c }), i++;
    else if (c === "{") {
      const end = src.indexOf("}", i);
      if (end < 0) throw new ExprError("Missing a closing } after a field name.");
      const name = src.slice(i + 1, end).trim();
      if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name)) throw new ExprError(`"${name}" isn't a field name.`);
      out.push({ k: "ref", v: name });
      i = end + 1;
    } else if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j]!)) j++;
      const v = Number(src.slice(i, j));
      if (!Number.isFinite(v)) throw new ExprError(`"${src.slice(i, j)}" isn't a number.`);
      out.push({ k: "num", v });
      i = j;
    } else throw new ExprError(`Unexpected "${c}". Use numbers, {fields}, + - * / and brackets.`);
  }
  return out;
}

export function parseExpr(src: string): Node {
  if (!src.trim()) throw new ExprError("Write a formula, for example {revenue} / {spend}.");
  if (src.length > MAX_EXPR_LENGTH) throw new ExprError(`A formula can be at most ${MAX_EXPR_LENGTH} characters.`);
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  const primary = (depth: number): Node => {
    if (depth > MAX_DEPTH) throw new ExprError("That formula is nested too deeply.");
    const t = take();
    if (!t) throw new ExprError("The formula ends too early.");
    if (t.k === "num") return { t: "num", v: t.v };
    if (t.k === "ref") return { t: "ref", name: t.v };
    if (t.v === "-") return { t: "neg", a: primary(depth + 1) };
    if (t.v === "(") {
      const e = sum(depth + 1);
      const close = take();
      if (!close || close.k !== "op" || close.v !== ")") throw new ExprError("Missing a closing bracket.");
      return e;
    }
    throw new ExprError(`Unexpected "${t.v}".`);
  };
  const product = (depth: number): Node => {
    let a = primary(depth);
    for (let t = peek(); t && t.k === "op" && (t.v === "*" || t.v === "/"); t = peek()) {
      take();
      a = { t: "bin", op: t.v as "*" | "/", a, b: primary(depth) };
    }
    return a;
  };
  const sum = (depth: number): Node => {
    let a = product(depth);
    for (let t = peek(); t && t.k === "op" && (t.v === "+" || t.v === "-"); t = peek()) {
      take();
      a = { t: "bin", op: t.v as "+" | "-", a, b: product(depth) };
    }
    return a;
  };
  const tree = sum(0);
  if (pos < tokens.length) throw new ExprError("Something is left over after the formula. Check the brackets and operators.");
  return tree;
}

/** The field names a formula uses. */
export function exprRefs(src: string): string[] {
  const refs = new Set<string>();
  const walk = (n: Node) => {
    if (n.t === "ref") refs.add(n.name);
    else if (n.t === "neg") walk(n.a);
    else if (n.t === "bin") (walk(n.a), walk(n.b));
  };
  walk(parseExpr(src));
  return [...refs];
}

/** Checks a formula against the names it may use. Returns the first problem in plain words, or null. */
export function checkExpr(src: string, allowed: ReadonlySet<string>): string | null {
  try {
    const unknown = exprRefs(src).find((r) => !allowed.has(r));
    return unknown ? `Unknown field {${unknown}}.` : null;
  } catch (err) {
    if (err instanceof ExprError) return err.message;
    throw err;
  }
}

/** Evaluates a formula. A missing field or a division by zero gives null. */
export function evalExpr(src: string, values: Record<string, number | null | undefined>): number | null {
  const run = (n: Node): number | null => {
    switch (n.t) {
      case "num":
        return n.v;
      case "ref": {
        const v = values[n.name];
        return typeof v === "number" && Number.isFinite(v) ? v : null;
      }
      case "neg": {
        const a = run(n.a);
        return a === null ? null : -a;
      }
      case "bin": {
        const a = run(n.a);
        const b = run(n.b);
        if (a === null || b === null) return null;
        if (n.op === "+") return a + b;
        if (n.op === "-") return a - b;
        if (n.op === "*") return a * b;
        return b === 0 ? null : a / b;
      }
    }
  };
  const r = run(parseExpr(src));
  return r !== null && Number.isFinite(r) ? r : null;
}
