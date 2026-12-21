import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { countryIndex } from "./geo-match";

const file = createRequire(import.meta.url).resolve("world-atlas/countries-50m.json");
const names = (JSON.parse(readFileSync(file, "utf8")) as { objects: { countries: { geometries: { properties: { name: string } }[] } } }).objects.countries.geometries.map((g) => g.properties.name);

describe("matching country values to the map", () => {
  const find = countryIndex(names);
  it("takes names, two-letter codes and common short forms", () => {
    expect([find("India"), find("in"), find(" USA "), find("US"), find("UAE"), find("uk"), find("Singapore"), find("Trinidad & Tobago"), find("South Korea")]).toEqual(["India", "India", "United States of America", "United States of America", "United Arab Emirates", "United Kingdom", "Singapore", "Trinidad and Tobago", "South Korea"]);
  });
  it("leaves cities and unknown text unmatched", () => {
    expect([find("Jaipur"), find(""), find("XX")]).toEqual([null, null, null]);
  });
});
