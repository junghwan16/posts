import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getCollection } from 'astro:content';

export async function GET(context: APIContext) {
  const posts = (await getCollection('posts')).sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf()
  );
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');

  return rss({
    title: '글 목록',
    description: '소프트웨어 개발과 팀의 일하는 방식에 관한 새 글을 전합니다.',
    site: new URL(`${base}/`, context.site!),
    items: posts.map((post) => ({
      title: post.data.title,
      pubDate: post.data.pubDate,
      description: post.data.description,
      link: `${base}/${post.id}/`,
    })),
  });
}
