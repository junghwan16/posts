const messages = [];

/**
 * A diagram or formula that can't be drawn. Astro only logs an error thrown while it reads
 * a post and would publish the post empty, so stopOnBroken fails the build at the end.
 */
export function broken(message, cause) {
  messages.push(message);
  return new Error(message, { cause });
}

export const stopOnBroken = {
  name: 'stop-on-broken-markdown',
  hooks: {
    'astro:build:done': () => {
      if (messages.length > 0) throw new Error(messages.join('\n'));
    },
  },
};
