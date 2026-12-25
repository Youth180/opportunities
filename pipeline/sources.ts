/** Each source turns one outside service into app items. Outside text is data only. */
import type { Item } from '../src/content/schema.ts';

export type Load = (url: string) => Promise<any>;
/** `fullText` is only for the blocked word check. It is never published. */
export type Draft = Partial<Item> & Pick<Item, 'id' | 'kind' | 'title' | 'url'> & { fullText?: string };

export const studentRole = /\b(intern(ship)?s?|co-?ops?|students?)\b/i;

const plain = (s: unknown, max: number) => {
  const text = String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, '’')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : text;
};
const https = (u: unknown) => String(u ?? '').replace(/^http:/, 'https:');
const day = (d: Date) => d.toISOString().slice(0, 10);
const inDays = (from: Date, n: number) => day(new Date(from.getTime() + n * 86400000));

// The feed gives moments in time, so the day depends on where the event is.
const zones: [string, RegExp][] = [
  ['America/Los_Angeles', /^(California|Washington|Oregon|Nevada|British Columbia|Yukon)$/],
  ['America/Denver', /^(Colorado|Utah|Arizona|New Mexico|Montana|Wyoming|Idaho|Alberta)$/],
  ['America/Chicago', /^(Texas|Illinois|Wisconsin|Minnesota|Iowa|Missouri|Arkansas|Louisiana|Mississippi|Alabama|Oklahoma|Kansas|Nebraska|South Dakota|North Dakota|Tennessee|Manitoba|Saskatchewan)$/],
  ['America/Anchorage', /^Alaska$/],
  ['Pacific/Honolulu', /^Hawaii$/],
];
function localDay(moment: unknown, state: unknown): string {
  const text = String(moment);
  const time = new Date(text);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(time.getTime())) return text.slice(0, 10);
  const timeZone = zones.find(([, states]) => states.test(String(state)))?.[0] ?? 'America/Toronto';
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(time);
}

export async function hackclub(load: Load, today: Date): Promise<Draft[]> {
  const events = (await load('https://hackathons.hackclub.com/api/events/upcoming')) as any[];
  return events
    .filter((e) => e.virtual || ['CA', 'US'].includes(e.countryCode))
    .filter((e) => localDay(e.end, e.state) >= day(today))
    .map((e) => ({
      id: `hackclub-${e.id}`,
      kind: 'extracurricular',
      title: plain(e.name, 120),
      summary: 'Student hackathon',
      url: https(e.website),
      // No region means open anywhere.
      regions: e.virtual ? [] : [e.countryCode === 'CA' ? 'Canada' : 'United States'],
      audiences: ['High school'],
      location: e.virtual ? 'Online' : plain([e.city, e.state].filter(Boolean).join(', '), 80) || undefined,
      dates: [...new Set([e.start, e.end].map((d) => localDay(d, e.state)))].join(' to '),
      hideAfter: localDay(e.end, e.state),
      source: { name: 'Hack Club Hackathons', url: 'https://hackathons.hackclub.com/' },
    }));
}

export async function adzuna(
  load: Load,
  today: Date,
  o: { countries: string[]; searches: string[]; perSearch: number },
  keys: { id?: string; key?: string },
): Promise<Draft[]> {
  if (!keys.id || !keys.key) throw new Error('ADZUNA_APP_ID and ADZUNA_APP_KEY are not set');
  const out: Draft[] = [];
  for (const country of o.countries) {
    for (const what of o.searches) {
      const q = new URLSearchParams({
        app_id: keys.id,
        app_key: keys.key,
        results_per_page: String(o.perSearch),
        title_only: what,
        max_days_old: '21',
        sort_by: 'date',
      });
      const { results } = await load(`https://api.adzuna.com/v1/api/jobs/${country}/search/1?${q}`);
      for (const j of results) {
        out.push({
          id: `adzuna-${j.id}`,
          kind: 'job',
          title: plain(j.title, 160),
          summary: plain(j.description, 220),
          fullText: plain(j.description, 20000),
          url: https(j.redirect_url),
          regions: [country === 'ca' ? 'Canada' : 'United States'],
          organization: plain(j.company?.display_name, 100) || undefined,
          location: plain(j.location?.display_name, 100) || undefined,
          hideAfter: inDays(new Date(j.created), 30),
          source: { name: 'Jobs by Adzuna', url: country === 'ca' ? 'https://www.adzuna.ca/' : 'https://www.adzuna.com/' },
        });
      }
    }
  }
  return out;
}

export async function greenhouse(load: Load, today: Date, o: { boards: { id: string; name: string }[] }): Promise<Draft[]> {
  const out: Draft[] = [];
  for (const board of o.boards) {
    const { jobs } = await load(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board.id)}/jobs`);
    for (const j of jobs) {
      if (!studentRole.test(j.title) && !/\b(new grad(uate)?s?|entry[- ]level|apprentice(ship)?s?)\b/i.test(j.title)) continue;
      out.push({
        id: `greenhouse-${j.id}`,
        kind: 'job',
        title: plain(j.title, 160),
        url: https(j.absolute_url),
        organization: board.name,
        location: plain(j.location?.name, 100) || undefined,
        // The job is listed again tomorrow if it is still open.
        hideAfter: inDays(today, 7),
        source: { name: board.name, url: https(j.absolute_url) },
      });
    }
  }
  return out;
}

export async function volunteerconnector(load: Load, today: Date, o: { pages: number }): Promise<Draft[]> {
  const out: Draft[] = [];
  let url: string | null = 'https://www.volunteerconnector.org/api/search/';
  for (let page = 0; url && page < o.pages; page++) {
    const data: any = await load(url);
    for (const v of data.results) {
      // Only roles that say they welcome young people.
      if (!/\b(youth|high school|students?|1[3-6]\s*(\+|years|and (up|over|older)))/i.test(`${v.title} ${v.description}`)) continue;
      out.push({
        id: `volunteerconnector-${v.id}`,
        kind: 'volunteering',
        title: plain(v.title, 160),
        summary: plain(v.description, 220),
        fullText: plain(v.description, 20000),
        url: https(v.url),
        regions: ['Canada'],
        organization: plain(v.organization?.name, 120) || undefined,
        location: v.remote_or_online ? 'Online' : v.audience?.regions?.join(', ') || undefined,
        dates: plain(v.dates, 80) || undefined,
        hideAfter: inDays(today, 7),
        source: { name: 'VolunteerConnector', url: 'https://www.volunteerconnector.org/' },
      });
    }
    url = data.next && String(data.next).startsWith('https://www.volunteerconnector.org/') ? data.next : null;
  }
  return out;
}

const canada = /\bCanada$/;
const states = 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming';
const codes = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|PR|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY';
const unitedStates = new RegExp(`, (${codes})$|^(NYC|SF|South SF|LA|United States|Remote in USA?|${states})$`);
const fields: [RegExp, string][] = [
  [/software/i, 'Software'],
  [/data|AI/, 'AI and data'],
  [/product/i, 'Product'],
  [/hardware/i, 'Hardware'],
  [/quant/i, 'Finance'],
];
const seasonEnd: Record<string, number> = { Winter: 4, Spring: 5, Summer: 8, Fall: 12 };

/** "Summer 2026" is over once August 2026 is. "N/A" means the employer did not say. */
function termOpen(term: string, today: Date): boolean {
  const m = /^(Winter|Spring|Summer|Fall) (\d{4})$/.exec(term);
  return !m || Date.UTC(Number(m[2]), seasonEnd[m[1]], 0) >= today.getTime();
}

/** Used with Simplify's permission. Credit and a link back to the list are shown on every role. */
export async function simplify(load: Load, today: Date, o: { repo: string; days: number; max: number }): Promise<Draft[]> {
  const roles = (await load(`https://raw.githubusercontent.com/${o.repo}/dev/.github/scripts/listings.json`)) as any[];
  const since = today.getTime() / 1000 - o.days * 86400;
  const found = roles
    .filter((r) => r?.active && r.is_visible && r.date_posted >= since)
    .filter((r) => String(r.degrees).includes("Bachelor's") && studentRole.test(r.title))
    .filter((r) => [r.terms ?? []].flat().every((t) => t === 'N/A') || [r.terms ?? []].flat().some((t: string) => t !== 'N/A' && termOpen(t, today)))
    .map((r) => {
      const places = ([r.locations ?? []].flat() as string[]).filter((l) => canada.test(l) || unitedStates.test(l));
      const regions = [];
      if (places.some((l) => canada.test(l))) regions.push('Canada');
      if (places.some((l) => !canada.test(l))) regions.push('United States');
      return { r, places, regions };
    })
    .filter((x) => x.regions.length > 0)
    .sort((a, b) => b.r.date_posted - a.r.date_posted);
  // Canadian roles are fewer, so they are kept first. The rest is filled with the newest.
  const inCanada = found.filter((x) => x.regions.includes('Canada'));
  const picked = new Set([...new Set([...inCanada, ...found])].slice(0, o.max));
  return found
    .filter((x) => picked.has(x))
    .map(({ r, places, regions }) => ({
      id: `simplify-${r.id}`,
      kind: 'job',
      title: plain(r.title, 160),
      url: https(r.url),
      regions,
      audiences: ['University'],
      topics: fields.filter(([test]) => test.test(r.category)).slice(0, 1).map(([, label]) => label),
      organization: plain(r.company_name, 100) || undefined,
      location: places.slice(0, 2).join('; ') + (places.length > 2 ? ` and ${places.length - 2} more` : ''),
      dates: [r.terms ?? []].flat().filter((t: string) => t !== 'N/A' && termOpen(t, today)).join(', ') || undefined,
      // Listed again tomorrow if it is still open.
      hideAfter: inDays(today, 7),
      source: { name: 'Simplify and Pitt CSC', url: `https://github.com/${o.repo}` },
    }));
}
