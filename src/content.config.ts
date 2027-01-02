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

// Ways to work with AI that others shared, a timeline on /ai/. The body, with a prompt to try, can be left out.
const tips = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/tips' }),
  schema: z.object({
    title: z.string(),
    /** What the source says, in Korean */
    description: z.string(),
    author: z.string(),
    url: z.string().url(),
    /** When the source was written */
    date: z.coerce.date(),
    also: z.array(z.object({ title: z.string(), url: z.string().url() })).default([]),
  }),
});

export const collections = { posts, reading, tips };
