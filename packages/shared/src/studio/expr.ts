/**
 * Calculated fields: arithmetic over measures, like "{revenue} / {spend}". Parsed here and worked out on the rows the
 * database already added up, so a formula never reaches SQL.
 *
 * Grammar: number | {name} | ( expr ) | -expr | function(expr, …) | expr (+ - * / > >= < <= = !=) expr.
 * A comparison is 1 when true and 0 when false, so IF({spend} > 1000, 1, 0) reads the way it looks.
 */
export const MAX_EXPR_LENGTH = 200;
const MAX_DEPTH = 10;

type Op = "+" | "-" | "*" | "/" | ">" | ">=" | "<" | "<=" | "=" | "!=";
type Node = { t: "num"; v: number } | { t: "ref"; name: string } | { t: "neg"; a: Node } | { t: "bin"; op: Op; a: Node; b: Node } | { t: "call"; fn: ExprFunction; args: Node[] };

/** Name → [fewest, most] arguments. */
export const EXPR_FUNCTIONS = { if: [3, 3], and: [2, 8], or: [2, 8], not: [1, 1], min: [2, 8], max: [2, 8], abs: [1, 1], round: [1, 2], floor: [1, 1], ceil: [1, 1], sqrt: [1, 1], log: [1, 1], pow: [2, 2], coalesce: [2, 8] } as const;
export type ExprFunction = keyof typeof EXPR_FUNCTIONS;

export class ExprError extends Error {}

type Token = { k: "num"; v: number } | { k: "ref"; v: string } | { k: "op"; v: string } | { k: "fn"; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === " " || c === "\t") i++;
    else if (src.startsWith(">=", i) || src.startsWith("<=", i) || src.startsWith("!=", i)) out.push({ k: "op", v: src.slice(i, i + 2) }), (i += 2);
    else if ("+-*/(),<>=".includes(c)) out.push({ k: "op", v: c }), i++;
    else if (/[A-Za-z]/.test(c)) {
      const word = /^[A-Za-z]+/.exec(src.slice(i))![0];
      if (!Object.hasOwn(EXPR_FUNCTIONS, word.toLowerCase())) throw new ExprError(`Unexpected "${word}". Field names go in {braces}.`);
      out.push({ k: "fn", v: word.toLowerCase() });
      i += word.length;
    }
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
    if (t.k === "fn") {
      const fn = t.v as ExprFunction;
      const punct = (v: string) => {
        const n = take();
        return n?.k === "op" && n.v === v;
      };
      if (!punct("(")) throw new ExprError(`Put a bracket after ${fn}.`);
      const args = [compare(depth + 1)];
      for (let n = peek(); n?.k === "op" && n.v === ","; n = peek()) {
        take();
        args.push(compare(depth + 1));
      }
      if (!punct(")")) throw new ExprError("Missing a closing bracket.");
      const [least, most] = EXPR_FUNCTIONS[fn];
      if (args.length < least || args.length > most) throw new ExprError(`${fn} takes ${least === most ? least : `${least} to ${most}`} values.`);
      return { t: "call", fn, args };
    }
    if (t.v === "-") return { t: "neg", a: primary(depth + 1) };
    if (t.v === "(") {
      const e = compare(depth + 1);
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
  const compare = (depth: number): Node => {
    const a = sum(depth);
    const t = peek();
    if (t && t.k === "op" && [">", ">=", "<", "<=", "=", "!="].includes(t.v)) {
      take();
      return { t: "bin", op: t.v as Op, a, b: sum(depth) };
    }
    return a;
  };
  const tree = compare(0);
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
    else if (n.t === "call") n.args.forEach(walk);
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
  const call = (fn: ExprFunction, args: Node[]): number | null => {
    // if and coalesce only look at what they need; the rest give nothing when any input is missing.
    if (fn === "if") {
      const test = run(args[0]!);
      return test === null ? null : run(args[test !== 0 ? 1 : 2]!);
    }
    if (fn === "coalesce") {
      for (const a of args) {
        const v = run(a);
        if (v !== null) return v;
      }
      return null;
    }
    const v = args.map(run);
    if (v.some((x) => x === null)) return null;
    const [a, b] = v as number[];
    if (fn === "and") return (v as number[]).every((x) => x !== 0) ? 1 : 0;
    if (fn === "or") return (v as number[]).some((x) => x !== 0) ? 1 : 0;
    if (fn === "not") return a === 0 ? 1 : 0;
    if (fn === "min") return Math.min(...(v as number[]));
    if (fn === "max") return Math.max(...(v as number[]));
    if (fn === "abs") return Math.abs(a!);
    if (fn === "round") {
      const f = 10 ** Math.max(0, Math.min(6, Math.trunc(b ?? 0)));
      return Math.round(a! * f) / f;
    }
    if (fn === "floor") return Math.floor(a!);
    if (fn === "ceil") return Math.ceil(a!);
    if (fn === "sqrt") return a! < 0 ? null : Math.sqrt(a!);
    if (fn === "log") return a! <= 0 ? null : Math.log(a!);
    return a! ** b!;
  };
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
        if (n.op === "/") return b === 0 ? null : a / b;
        const truth = n.op === ">" ? a > b : n.op === ">=" ? a >= b : n.op === "<" ? a < b : n.op === "<=" ? a <= b : n.op === "=" ? a === b : a !== b;
        return truth ? 1 : 0;
      }
      case "call":
        return call(n.fn, n.args);
    }
  };
  const r = run(parseExpr(src));
  return r !== null && Number.isFinite(r) ? r : null;
}
