import { extentTableUrl, type MapLevel } from './VectorTiles';

type ExtentTable = Record<string, number[]>;

const tables: Partial<Record<MapLevel, Promise<ExtentTable>>> = {};

/** Starts loading a level's extent table, so the first selection there finds it ready. */
export function loadExtents(level: MapLevel): Promise<ExtentTable> {
  let table = tables[level];
  if (!table) {
    table = fetch(extentTableUrl(level)).then(r => {
      if (!r.ok) { throw new Error(`Extent table for ${level}: ${r.status}`); }
      return r.json() as Promise<ExtentTable>;
    });
    tables[level] = table;
    // A failed load is not kept: the next selection tries again.
    table.catch(() => { if (tables[level] === table) { delete tables[level]; } });
  }
  return table;
}

/** The whole area's extent [minx, miny, maxx, maxy] in EPSG:3857, or null if unknown. */
export function getFeatureExtent(level: MapLevel, code: string): Promise<number[] | null> {
  return loadExtents(level).then(table => table[code] ?? null, () => null);
}
