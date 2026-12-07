import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://junghwan16.github.io',
  base: '/posts',
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      defaultColor: false,
    },
  },
});
