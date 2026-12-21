/**
 * Text and date formulas for a field of your own, like concat({campaign}, " / ", {platform}) or monthname({date}).
 * This file only reads the formula. The SQL for each function is fixed in core, and every literal travels as a placeholder.
 */
export const MAX_TEXT_FORMULA = 200;

export type TextNode = { t: "text"; v: string } | { t: "num"; v: number } | { t: "field"; name: string } | { t: "call"; fn: TextFunction; args: TextNode[] };

/** Name → what each argument must be: "x" any expression, "s" quoted text, "n" whole number, "d" the {date} field. */
export const TEXT_FUNCTIONS = {
  concat: ["x", "x"],
  upper: ["x"],
  lower: ["x"],
  proper: ["x"],
  trim: ["x"],
  left: ["x", "n"],
  right: ["x", "n"],
  substr: ["x", "n", "n"],
  replace: ["x", "s", "s"],
  split: ["x", "s", "n"],
  extract: ["x", "s"],
  length: ["x"],
  contains: ["x", "s", "x", "x"],
  year: ["d"],
  quarter: ["d"],
  month: ["d"],
  monthname: ["d"],
  dayname: ["d"],
  dayofmonth: ["d"],
  week: ["d"],
  dayssince: ["d"],
} as const;
export type TextFunction = keyof typeof TEXT_FUNCTIONS;

export class TextFormulaError extends Error {}

type Token = { k: "text" | "field" | "word" | "punct"; v: string } | { k: "num"; v: number };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  const rules: [RegExp, (m: RegExpExecArray) => Token | null][] = [
    [/^\s+/, () => null],
    [/^\{\s*([A-Za-z][A-Za-z0-9_]{0,40})\s*\}/, (m) => ({ k: "field", v: m[1]! })],
    [/^"([^"]{0,100})"/, (m) => ({ k: "text", v: m[1]! })],
    [/^'([^']{0,100})'/, (m) => ({ k: "text", v: m[1]! })],
    [/^\d{1,3}/, (m) => ({ k: "num", v: Number(m[0]) })],
    [/^[A-Za-z]+/, (m) => ({ k: "word", v: m[0].toLowerCase() })],
    [/^[(),]/, (m) => ({ k: "punct", v: m[0] })],
  ];
  let rest = src;
  while (rest) {
    const rule = rules.find(([re]) => re.test(rest));
    if (!rule) throw new TextFormulaError(`Unexpected "${rest[0]}". Fields go in {braces} and text in "quotes".`);
    const m = rule[0].exec(rest)!;
    const token = rule[1](m);
    if (token) out.push(token);
    rest = rest.slice(m[0].length);
  }
  return out;
}

export function parseTextFormula(src: string): TextNode {
  if (!src.trim()) throw new TextFormulaError('Write a formula, for example upper({campaign}).');
  if (src.length > MAX_TEXT_FORMULA) throw new TextFormulaError(`A formula can be at most ${MAX_TEXT_FORMULA} characters.`);
  const tokens = tokenize(src);
  let pos = 0;
  const punct = (v: string) => {
    const t = tokens[pos];
    if (t?.k !== "punct" || t.v !== v) return false;
    pos++;
    return true;
  };
  const node = (depth: number): TextNode => {
    if (depth > 8) throw new TextFormulaError("That formula is nested too deeply.");
    const t = tokens[pos++];
    if (!t) throw new TextFormulaError("The formula ends too early.");
    if (t.k === "text") return { t: "text", v: t.v };
    if (t.k === "num") return { t: "num", v: t.v };
    if (t.k === "field") return { t: "field", name: t.v };
    if (t.k !== "word" || !Object.hasOwn(TEXT_FUNCTIONS, t.v)) throw new TextFormulaError(`"${t.v}" isn't a function. Fields go in {braces}.`);
    const fn = t.v as TextFunction;
    if (!punct("(")) throw new TextFormulaError(`Put a bracket after ${fn}.`);
    const args: TextNode[] = [];
    do args.push(node(depth + 1));
    while (punct(","));
    if (!punct(")")) throw new TextFormulaError("Missing a closing bracket.");
    const want = TEXT_FUNCTIONS[fn];
    const many = fn === "concat";
    if (many ? args.length < 2 || args.length > 8 : args.length !== want.length) throw new TextFormulaError(`${fn} takes ${many ? "2 to 8" : want.length} values.`);
    args.forEach((a, i) => {
      const kind = many ? "x" : want[i]!;
      if (kind === "s" && a.t !== "text") throw new TextFormulaError(`${fn}: value ${i + 1} must be text in quotes.`);
      if (kind === "n" && a.t !== "num") throw new TextFormulaError(`${fn}: value ${i + 1} must be a whole number.`);
      if (kind === "d" && !(a.t === "field" && a.name === "date")) throw new TextFormulaError(`${fn} works on {date}.`);
    });
    if (fn === "split" && (args[2] as { v: number }).v < 1) throw new TextFormulaError("split counts parts from 1.");
    return { t: "call", fn, args };
  };
  const tree = node(0);
  if (pos < tokens.length) throw new TextFormulaError("Something is left over after the formula.");
  return tree;
}

export function textFormulaFields(src: string): string[] {
  const out = new Set<string>();
  const walk = (n: TextNode) => {
    if (n.t === "field") out.add(n.name);
    else if (n.t === "call") n.args.forEach(walk);
  };
  walk(parseTextFormula(src));
  return [...out];
}

/** The first problem with a formula over these fields, in plain words, or null. */
export function checkTextFormula(src: string, fields: ReadonlySet<string>): string | null {
  try {
    const used = textFormulaFields(src);
    if (!used.length) return "Use at least one field.";
    const unknown = used.find((f) => !fields.has(f));
    return unknown ? `Unknown field {${unknown}}.` : null;
  } catch (err) {
    if (err instanceof TextFormulaError) return err.message;
    throw err;
  }
}
