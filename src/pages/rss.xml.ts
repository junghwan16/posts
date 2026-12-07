import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getCollection } from 'astro:content';

export async function GET(context: APIContext) {
  const posts = (await getCollection('posts')).sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf()
  );
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');

  return rss({
    title: 'posts — jeff.cho',
    description: '매우 작고 작은 블로그를 목표로 합니다.',
    site: new URL(`${base}/`, context.site!),
    items: posts.map((post) => ({
      title: post.data.title,
      pubDate: post.data.pubDate,
      description: post.data.description,
      link: `${base}/${post.id}/`,
    })),
  });
}
