/**
 * Two people editing one dashboard: put both sets of changes together. `base` is what both started from. A thing only
 * one side touched keeps that side's version; where both changed the same property, `mine` wins. Removing something
 * the other person was editing keeps it, so nobody's work disappears unseen.
 */
import type { DashboardDoc } from "./doc";

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};

type Obj = Record<string, unknown>;

/** Property by property, so moving a chart and renaming it at the same time both survive. */
function object<T extends object>(base: T | undefined, mine: T, theirs: T, special: Partial<Record<keyof T, (b: never, m: never, t: never) => unknown>> = {}): T {
  const out: Obj = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const [b, m, t] = [(base as Obj | undefined)?.[k], (mine as Obj)[k], (theirs as Obj)[k]];
    const own = special[k as keyof T] as ((b: unknown, m: unknown, t: unknown) => unknown) | undefined;
    const value = same(m, t) ? m : same(m, b) ? t : same(t, b) ? m : own ? own(b, m, t) : m;
    if (value !== undefined) out[k] = value;
  }
  return out as T;
}

/** Lists of things with a key: their order, with what I added at the end. */
function list<T extends object>(base: readonly T[], mine: readonly T[], theirs: readonly T[], key: (x: T) => string, merge: (b: T | undefined, m: T, t: T) => T = object): T[] {
  const by = (l: readonly T[]) => new Map(l.map((x) => [key(x), x]));
  const [b, m, t] = [by(base), by(mine), by(theirs)];
  const out: T[] = [];
  for (const id of new Set([...t.keys(), ...m.keys()])) {
    const [was, mineNow, theirsNow] = [b.get(id), m.get(id), t.get(id)];
    if (mineNow && theirsNow) out.push(merge(was, mineNow, theirsNow));
    else {
      const left = mineNow ?? theirsNow!;
      // Only on one side: new there, or removed by the other. A removal holds unless the survivor was edited.
      if (!was || !same(was, left)) out.push(left);
    }
  }
  return out;
}

export function mergeDocs(base: DashboardDoc, mine: DashboardDoc, theirs: DashboardDoc): DashboardDoc {
  type Page = DashboardDoc["pages"][number];
  const pages = list<Page>(base.pages, mine.pages, theirs.pages, (p) => p.id, (b, m, t) =>
    object(b, m, t, { widgets: ((bw: Page["widgets"] | undefined, mw: Page["widgets"], tw: Page["widgets"]) => list(bw ?? [], mw, tw, (w) => w.id)) as never }),
  );
  return {
    ...object(base, mine, theirs),
    calcs: list(base.calcs, mine.calcs, theirs.calcs, (c) => c.id),
    groupings: list(base.groupings, mine.groupings, theirs.groupings, (g) => g.id),
    params: list(base.params, mine.params, theirs.params, (p) => p.key),
    controls: { date: object(base.controls.date, mine.controls.date, theirs.controls.date), items: list(base.controls.items, mine.controls.items, theirs.controls.items, (c) => c.id) },
    pages,
  };
}
