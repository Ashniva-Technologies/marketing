// Only what the map uses of these two libraries.
declare module "d3-geo" {
  export function geoNaturalEarth1(): { fitSize(size: [number, number], object: unknown): unknown };
  export function geoPath(projection: unknown): (object: unknown) => string | null;
}
declare module "topojson-client" {
  export function feature(topology: unknown, object: string): unknown;
}
