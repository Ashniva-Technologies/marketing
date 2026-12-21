/** Matches the country names and codes found in data to the names on the world map (Natural Earth). */

// Map name → other ways people and platforms write it.
const ALIASES: Record<string, string[]> = {
  "United States of America": ["us", "usa", "united states"],
  "United Kingdom": ["gb", "uk", "great britain", "england"],
  "United Arab Emirates": ["ae", "uae"],
  "Dem. Rep. Congo": ["cd", "democratic republic of the congo", "congo - kinshasa"],
  Congo: ["cg", "congo - brazzaville", "republic of the congo"],
  "Central African Rep.": ["cf", "central african republic"],
  "Dominican Rep.": ["do", "dominican republic"],
  "Eq. Guinea": ["gq", "equatorial guinea"],
  "S. Sudan": ["ss", "south sudan"],
  "W. Sahara": ["eh", "western sahara"],
  "Bosnia and Herz.": ["ba", "bosnia and herzegovina"],
  "Côte d'Ivoire": ["ci", "ivory coast"],
  Czechia: ["cz", "czech republic"],
  eSwatini: ["sz", "swaziland"],
  Macedonia: ["mk", "north macedonia"],
  Myanmar: ["mm", "burma", "myanmar (burma)"],
  "Solomon Is.": ["sb", "solomon islands"],
  Turkey: ["tr", "türkiye", "turkiye"],
  Palestine: ["ps", "palestinian territories"],
  "Hong Kong": ["hk", "hong kong sar china"],
  Macao: ["mo", "macau", "macao sar china"],
};

const norm = (s: string) => s.trim().toLowerCase().replace(/&/g, "and").replace(/[’]/g, "'").replace(/\s+/g, " ");

/** A lookup from anything a row might say (name, two-letter code, alias) to the map's own name. */
export function countryIndex(mapNames: readonly string[]): (value: string) => string | null {
  const index = new Map<string, string>();
  for (const name of mapNames) index.set(norm(name), name);
  const english = new Intl.DisplayNames(["en"], { type: "region" });
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const a of letters) {
    for (const b of letters) {
      const code = a + b;
      const full = english.of(code);
      const hit = full && full !== code ? index.get(norm(full)) : undefined;
      if (hit) index.set(code.toLowerCase(), hit);
    }
  }
  for (const [name, others] of Object.entries(ALIASES)) {
    if (!index.has(norm(name))) continue;
    for (const other of others) index.set(norm(other), name);
  }
  return (value) => index.get(norm(value)) ?? null;
}
