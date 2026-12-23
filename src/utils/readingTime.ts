/**
 * Estimate reading time in minutes for Korean/mixed technical prose.
 * Average Korean reading speed on screen is ~500 chars/min;
 * code blocks are weighted lighter for scanning.
 */
export function getReadingTime(body: string | undefined): number {
  if (!body) return 1;

  const withoutCode = body.replace(/```[\s\S]*?```/g, '');
  const codeMatches = body.match(/```[\s\S]*?```/g) ?? [];
  const codeChars = codeMatches.reduce((sum, block) => sum + block.length, 0);

  const proseChars = withoutCode
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`~|-]/g, '')
    .replace(/\s+/g, '').length;

  const minutes = proseChars / 480 + codeChars / 1400;
  return Math.max(1, Math.round(minutes));
}

export function formatDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}. ${m}. ${d}.`;
}

export function formatMonthDay(date: Date): string {
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${m}. ${d}.`;
}
