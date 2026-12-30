// Titles and list items count as separate sentences even without final punctuation.
export function sentences(text: string): string[] {
  return text.split(/[.!?]+/).map((part) => part.trim()).filter(Boolean);
}

function words(text: string): string[] {
  return text.match(/[a-z0-9]+(?:['’][a-z0-9]+)*/gi) ?? [];
}

export function wordCount(text: string): number {
  return words(text).length;
}

// Approximate English syllables by vowel groups, ignoring most silent final e's.
function syllables(word: string): number {
  const lower = word.toLowerCase().replace(/['’]/g, '');
  const stem = /[^aeiouy]le$/.test(lower) ? lower : lower.replace(/e$/, '');
  return Math.max(1, stem.match(/[aeiouy]+/g)?.length ?? 0);
}

export function fleschKincaidGrade(fields: readonly string[]): number {
  const lines = fields.flatMap(sentences);
  const tokens = lines.flatMap(words);
  if (!tokens.length) throw new Error('Expected text to score.');
  const total = tokens.reduce((sum, token) => sum + syllables(token), 0);
  return 0.39 * tokens.length / lines.length + 11.8 * total / tokens.length - 15.59;
}
