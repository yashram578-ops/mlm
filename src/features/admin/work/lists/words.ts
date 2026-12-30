export const TYPES: Record<string, string> = { green: 'Green', orange: 'Orange', red: 'Red' };
export const LANGUAGES: Record<string, string> = { en: 'English', hi: 'Hindi', gu: 'Gujarati' };
export const why = { name: 'why', label: 'Write why', as: 'long' } as const;
/** The server needs a reason of at least 3 letters. */
export const needsWhy = (v: { text: (n: string) => string }) => v.text('why').length < 3 ? 'Write why.' : undefined;
