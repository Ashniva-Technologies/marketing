"use client";

import type { StudioResult } from "@ashniva/shared";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { useEffect, useMemo, useState } from "react";
import { feature } from "topojson-client";
import { formatValue } from "../format";
import { countryIndex } from "./geo-match";

interface Country {
  type: "Feature";
  properties: { name: string };
  geometry: unknown;
}

const WIDTH = 960;
const HEIGHT = 470;

/** The outlines are large, so they load only when a map is on screen. */
async function loadWorld() {
  const topology = (await import("world-atlas/countries-50m.json")).default;
  const countries = (feature(topology, "countries") as { features: Country[] }).features.filter((c) => c.properties.name !== "Antarctica");
  const path = geoPath(geoNaturalEarth1().fitSize([WIDTH, HEIGHT], { type: "FeatureCollection", features: countries }));
  return { shapes: countries.map((c) => ({ name: c.properties.name, d: path(c) ?? "" })), find: countryIndex(countries.map((c) => c.properties.name)) };
}

export function GeoView({ result, onPick }: { result: StudioResult; onPick?: (value: string) => void }) {
  const [world, setWorld] = useState<Awaited<ReturnType<typeof loadWorld>> | "failed" | null>(null);
  useEffect(() => {
    let live = true;
    loadWorld().then((w) => live && setWorld(w), () => live && setWorld("failed"));
    return () => void (live = false);
  }, []);
  const at = result.columns.findIndex((c) => c.kind === "metric");
  const metric = result.columns[at]!;
  const data = useMemo(() => {
    const byName = new Map<string, { value: number; raw: string }>();
    const unknown: string[] = [];
    if (!world || world === "failed") return { byName, unknown };
    for (const row of result.rows) {
      const raw = String(row[0] ?? "");
      const name = world.find(raw);
      if (!name) unknown.push(raw || "(blank)");
      // Sums and counts add up across two spellings of one country; a ratio keeps the first (the larger).
      else if (!byName.has(name)) byName.set(name, { value: Number(row[at]) || 0, raw });
      else if (metric.format === "number" || metric.format === "money") byName.get(name)!.value += Number(row[at]) || 0;
    }
    return { byName, unknown };
  }, [world, result.rows, at, metric.format]);

  if (world === "failed") return <p role="alert" className="flex h-full items-center justify-center text-sm text-muted-foreground">The map couldn&apos;t be loaded</p>;
  if (!world) return <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Loading the map…</p>;
  const max = Math.max(0, ...[...data.byName.values()].map((v) => v.value));
  const show = (v: number) => formatValue(v, metric.format, result.currency);
  return (
    <div className="flex h-full min-h-0 flex-col gap-1">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="min-h-0 w-full flex-1" role="img" aria-label={`${metric.label} by country`}>
        {world.shapes.map((s) => {
          const hit = data.byName.get(s.name);
          // Square root, so one very large country doesn't leave the rest looking empty.
          const share = hit && max > 0 ? Math.sqrt(Math.max(0, hit.value) / max) : 0;
          return (
            <path key={s.name} d={s.d} stroke="var(--card)" strokeWidth={0.5} fill={hit ? `color-mix(in srgb, var(--chart-1) ${Math.round(20 + share * 80)}%, var(--muted))` : "var(--muted)"} className={hit && onPick ? "cursor-pointer" : undefined} onClick={hit && onPick ? () => onPick(hit.raw) : undefined}>
              <title>{hit ? `${s.name}: ${show(hit.value)}` : s.name}</title>
            </path>
          );
        })}
      </svg>
      <p className="shrink-0 truncate text-xs text-muted-foreground" title={data.unknown.join(", ")}>
        {data.byName.size === 0 ? "No value here is a country name or two-letter code. " : `${metric.label}: up to ${show(max)}. `}
        {data.unknown.length > 0 && `Not on the map: ${data.unknown.slice(0, 5).join(", ")}${data.unknown.length > 5 ? ` and ${data.unknown.length - 5} more` : ""}`}
      </p>
    </div>
  );
}
