/**
 * Daily update. Run: node pipeline/run.ts <output folder>
 * Writes content.json and report.md there. It never publishes anything itself.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { contentSchema, type Item } from '../src/content/schema.ts';
import { merge } from './build.ts';
import { adzuna, greenhouse, hackclub, simplify, volunteerconnector, type Draft, type Load } from './sources.ts';

const root = join(import.meta.dirname, '..');
const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const out = process.argv[2];
if (!out) throw new Error('Give an output folder');

const headers = { 'User-Agent': 'youth180-app' };
const load: Load = async (url) => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  // The address can hold a key, so it is never printed.
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

const config = read('pipeline/config.json');
const base = contentSchema.parse(read('assets/content/content.json'));
const now = new Date();
const { sources: s } = config;
/** Yesterday's file, so one bad day at a source does not empty its listings. */
const lastFile = join(out, 'content.json');
const readLast = () => {
  try {
    return existsSync(lastFile) ? contentSchema.safeParse(JSON.parse(readFileSync(lastFile, 'utf8'))) : null;
  } catch {
    return null; // A damaged file is replaced by today's.
  }
};
const last = readLast();
const previous = (id: string): Item[] => (last?.success ? last.data.items.filter((i) => i.id.startsWith(`${id}-`)) : []);

const jobs: [string, boolean, () => Promise<Draft[]>][] = [
  ['Hack Club', s.hackclub.enabled, () => hackclub(load, now)],
  ['Adzuna', s.adzuna.enabled, () => adzuna(load, now, s.adzuna, { id: process.env.ADZUNA_APP_ID, key: process.env.ADZUNA_APP_KEY })],
  ['Simplify', s.simplify.enabled, () => simplify(load, now, s.simplify)],
  ['Greenhouse', s.greenhouse.enabled, () => greenhouse(load, now, s.greenhouse)],
  ['VolunteerConnector', s.volunteerconnector.enabled, () => volunteerconnector(load, now, s.volunteerconnector)],
];

const report = ['# Daily update', '', '## Sources', ''];
const collected = await Promise.all(
  jobs.map(async ([name, enabled, run]) => {
    if (!enabled) return { line: `- ${name}: off`, drafts: [] };
    const kept: Draft[] = previous(name.replace(/ /g, '').toLowerCase());
    try {
      const drafts = await run();
      // Nothing at all from a source that had listings means its format changed.
      if (drafts.length === 0 && kept.length > 0) throw new Error('it returned no listings');
      return { line: `- ${name}: ${drafts.length} found`, drafts };
    } catch (error) {
      const why = error instanceof Error ? error.message : 'unknown';
      return { line: `- ${name}: FAILED (${why}). Kept ${kept.length} from last time`, drafts: kept };
    }
  }),
);
report.push(...collected.map((c) => c.line));
const content = merge(base, collected.flatMap((c) => c.drafts), { now, words: config.blockedWords, ids: config.blockedIds });

/** "dead" is certain. "unsure" means the site refuses automatic checks or did not answer. */
async function check(url: string): Promise<'ok' | 'dead' | 'unsure'> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    await res.body?.cancel();
    return res.ok ? 'ok' : res.status === 404 || res.status === 410 ? 'dead' : 'unsure';
  } catch (error) {
    return (error as { cause?: { code?: string } }).cause?.code === 'ENOTFOUND' ? 'dead' : 'unsure';
  }
}
const queue = [...base.items];
const links: { url: string; title: string; state: string }[] = [];
await Promise.all(
  Array.from({ length: 16 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      links.push({ url: item.url, title: item.title, state: await check(item.url) });
    }
  }),
);
for (const [state, title] of [['dead', 'Broken links to fix'], ['unsure', 'Could not be checked']]) {
  const found = links.filter((l) => l.state === state);
  report.push('', `## ${title} (${found.length})`, '', ...found.map((l) => `- ${l.title}: ${l.url}`));
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'content.json'), JSON.stringify(content));
writeFileSync(join(out, 'report.md'), `${report.join('\n')}\n`);
console.log(`${content.items.length} items, ${content.items.length - base.items.length} live\n${report.join('\n')}`);
