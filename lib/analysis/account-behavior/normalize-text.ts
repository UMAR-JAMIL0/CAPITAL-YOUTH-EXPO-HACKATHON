export function normalizeText(input: string): string {
  return input
    .replace(/https?:\/\/\S+/gi, " <url> ")
    .replace(/@([A-Za-z0-9_]+)/g, " <mention> ")
    .replace(/[#]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en-US");
}

export function similarity(left: string, right: string): number {
  const a = new Set(normalizeText(left).split(" ").filter(Boolean));
  const b = new Set(normalizeText(right).split(" ").filter(Boolean));
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((token) => b.has(token)).length;
  const union = new Set([...a, ...b]).size;
  return union ? intersection / union : 0;
}

export function meaningfulText(input: string, minimumLength: number): boolean {
  return normalizeText(input).replace(/<url>|<mention>/g, "").trim().length >= minimumLength;
}

