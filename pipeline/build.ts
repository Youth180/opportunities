/** Pure steps of the daily update, kept apart from the network so they can be tested. */
import { contentSchema, type Content } from '../src/content/schema.ts';
import type { Draft } from './sources.ts';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** In a student role these name the team, not the level: "Product Manager Intern", "Senior Design Co-op". */
const levels = ['senior', 'sr', 'staff', 'principal', 'director', 'manager', 'head of', 'vp'];
const studentRole = /\b(intern(ship)?s?|co-?op|students?)\b/i;

export function isBlocked(d: Draft, words: string[], ids: string[]): boolean {
  if (ids.includes(d.id)) return true;
  const text = [d.title, d.summary, d.organization].filter(Boolean).join(' ').toLowerCase();
  const checked = studentRole.test(d.title) ? words.filter((w) => !levels.includes(w.toLowerCase())) : words;
  return checked.some((w) => new RegExp(`(^|[^a-z0-9])${escape(w.toLowerCase())}($|[^a-z0-9])`).test(text));
}

/** Adds live listings to the hand-picked lists. Invalid, blocked and repeated ones are left out. */
export function merge(base: Content, drafts: Draft[], o: { now: Date; words: string[]; ids: string[] }): Content {
  const one = contentSchema.shape.items.element;
  // Many job sites put the job number after the "?", so only tracking tags are ignored there.
  const key = (url: string) => {
    const u = new URL(url);
    for (const name of [...u.searchParams.keys()]) if (/^(utm_.*|ref|src|source)$/i.test(name)) u.searchParams.delete(name);
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`.toLowerCase();
  };
  const seen = new Set(base.items.map((i) => key(i.url)));
  const ids = new Set(base.items.map((i) => i.id));
  const items = [...base.items];
  for (const draft of drafts) {
    const parsed = one.safeParse(draft);
    if (!parsed.success || isBlocked(draft, o.words, o.ids)) continue;
    const item = parsed.data;
    const repeat = `${item.title}|${item.organization ?? ''}|${item.location ?? ''}`.toLowerCase();
    if (seen.has(key(item.url)) || seen.has(repeat) || ids.has(item.id)) continue;
    if (item.hideAfter && item.hideAfter < o.now.toISOString().slice(0, 10)) continue;
    seen.add(key(item.url)).add(repeat);
    ids.add(item.id);
    items.push(item);
  }
  return contentSchema.parse({ ...base, updatedAt: o.now.toISOString().replace(/\.\d+Z$/, 'Z'), items });
}
