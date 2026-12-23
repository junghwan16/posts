import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    description: z.string().optional(),
  }),
});

// Articles and videos from elsewhere, listed on /reading/. The body is the note shown under the title, and can be empty.
const reading = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/reading' }),
  schema: z.object({
    title: z.string(),
    url: z.string().url(),
    author: z.string(),
    format: z.enum(['article', 'video']).default('article'),
    addedDate: z.coerce.date(),
  }),
});

export const collections = { posts, reading };
