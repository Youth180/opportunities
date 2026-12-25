import { z } from 'zod';

const httpsUrl = z.url({ protocol: /^https$/ });
const text = z.string().trim();

export const kinds = ['scholarship', 'job', 'volunteering', 'extracurricular', 'resource'] as const;
export type Kind = (typeof kinds)[number];

const itemSchema = z.object({
  id: text.min(1).max(120),
  kind: z.enum(kinds),
  title: text.min(1).max(200),
  summary: text.max(600).default(''),
  url: httpsUrl,
  regions: z.array(text).default([]),
  audiences: z.array(text).default([]),
  topics: z.array(text).default([]),
  area: text.optional(),
  level: z.enum(['Beginner', 'Intermediate']).optional(),
  time: z.enum(['15 min', '1 hour', 'Weekend']).optional(),
  /** True for a site to search, rather than one thing to apply for. */
  hub: z.boolean().optional(),
  // Filled in for live listings only.
  organization: text.optional(),
  location: text.optional(),
  dates: text.optional(),
  /** Last day to show the listing. This is not a deadline and is never shown as one. */
  hideAfter: z.iso.date().optional(),
  source: z.object({ name: text.min(1), url: httpsUrl }).optional(),
});

export const contentSchema = z
  .object({
    schema: z.literal(1),
    updatedAt: z.iso.datetime(),
    challenge: z.object({ title: text.min(1), body: text }),
    items: z.array(itemSchema).min(1),
    guides: z.array(
      z.object({
        id: text.min(1),
        kind: z.enum(kinds),
        title: text.min(1),
        sections: z.array(z.object({ heading: text, items: z.array(text.min(1)).min(1) })).min(1),
      }),
    ),
  })
  .refine((c) => new Set(c.items.map((i) => i.id)).size === c.items.length, 'Item ids must be unique');

export type Content = z.infer<typeof contentSchema>;
export type Item = Content['items'][number];
export type Guide = Content['guides'][number];
