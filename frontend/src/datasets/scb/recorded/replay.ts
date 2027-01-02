/**
 * SCB's answers, recorded, so that the datasets can be tested without SCB.
 *
 * `answers/` holds one file per request: the request as the app sends it, and what
 * SCB answered. `replayScb()` makes `fetch` answer from those files; a request there
 * is no file for fails the test, so a dataset that starts asking for something else
 * is caught as well as one that reads the answer differently.
 *
 * An answer of more than MAX_CELLS cells is cut down to the first KEEP codes of its
 * largest dimension when it is recorded (the 3,363 RegSO become six), which keeps the
 * files small. The file's `cut` says so. The app's code never sees the difference: it
 * reads whichever areas the answer has.
 *
 * To add a request (a new dataset, a new test case): `npm run test:record`. It sends
 * the requests there is no file for to SCB, saves the answers, and writes the results
 * the new cases gave to `results/`. Read those before committing them: they are what
 * the tests will hold the code to from then on. The backend's two label files
 * (`api-geo-labels-*.json`) are written by hand: the names of the areas the cut
 * answers kept.
 */

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';
import { SCB_TABLES, type JsonStat2Response } from '@/util/scb';
import { buildStrides } from '@/util/jsonstat';

const MAX_CELLS = 3000;
const KEEP      = 6;

interface Recorded {
  request: string;       // "POST <url> <body>" or "GET <url>"
  cut?:    string;       // how the answer was cut down, if it was
  answer:  unknown;
}

const recorded = new Map<string, unknown>();
for (const file of Object.values(import.meta.glob<Recorded>('./answers/*.json', { eager: true, import: 'default' }))) {
  recorded.set(file.request, file.answer);
}

/** Makes `fetch` answer from the recorded files, for the tests of one file. */
export function replayScb(): void {
  const recording = process.env.SCB_RECORD === '1';
  const send      = globalThis.fetch;

  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const request = init?.body ? `${init.method ?? 'POST'} ${url} ${String(init.body)}` : `GET ${url}`;

    if (!recorded.has(request)) {
      if (!recording || !url.startsWith(SCB_TABLES)) {
        throw new Error(`No recorded answer for: ${request.slice(0, 300)}\n(see src/datasets/scb/recorded/replay.ts)`);
      }
      const response = await send(url, init);
      if (!response.ok) { throw new Error(`SCB answered ${response.status} to: ${request.slice(0, 300)}`); }
      save(request, await response.json());
      await new Promise(done => setTimeout(done, 400));   // SCB allows 30 requests per 10 s
    }
    return new Response(JSON.stringify(recorded.get(request)), { status: 200 });
  });
}

function save(request: string, answer: unknown): void {
  const { cut, kept } = cutDown(answer);
  const table = request.match(/tables\/(TAB\d+)\/(data|metadata)/);
  const name  = `${table ? `${table[1]}-${table[2]}` : 'other'}-${createHash('sha1').update(request).digest('hex').slice(0, 8)}.json`;
  const file: Recorded = { request, ...(cut ? { cut } : {}), answer: kept };
  writeFileSync(resolve(__dirname, 'answers', name), JSON.stringify(file) + '\n');
  recorded.set(request, kept);
}

/** A JSON-stat2 answer with more than MAX_CELLS cells, cut to the first KEEP codes of its largest dimension. */
function cutDown(answer: unknown): { cut?: string; kept: unknown } {
  const data = answer as Partial<JsonStat2Response>;
  if (!Array.isArray(data.value) || !Array.isArray(data.size) || !data.id || !data.dimension || data.value.length <= MAX_CELLS) {
    return { kept: answer };
  }
  const position = data.size.indexOf(Math.max(...data.size));
  const name     = data.id[position];
  const stride   = buildStrides(data.size)[position];
  const size     = data.size[position];
  const category = data.dimension[name].category;
  const keep     = (code: string) => category.index[code] < KEEP;

  // `status` (why a cell has no figure) is keyed by the cell's place in the full answer, which the cut changes.
  const whole = { ...data } as JsonStat2Response & { status?: unknown };
  delete whole.status;
  const kept: JsonStat2Response = {
    ...whole,
    size:  data.size.map((n, i) => i === position ? KEEP : n),
    value: data.value.filter((_, i) => Math.floor(i / stride) % size < KEEP),
    dimension: {
      ...data.dimension,
      [name]: {
        ...data.dimension[name],
        category: {
          ...category,
          index: Object.fromEntries(Object.entries(category.index).filter(([code]) => keep(code))),
          label: Object.fromEntries(Object.entries(category.label).filter(([code]) => keep(code))),
        },
      },
    },
  };
  return { cut: `${name}: the first ${KEEP} of ${size}`, kept };
}
