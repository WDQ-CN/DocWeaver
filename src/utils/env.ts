export function readPositiveInt(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return undefined;
  return Math.floor(parsed);
}

export function envPositiveInt(name: string, fallback: number): number {
  return readPositiveInt(process.env[name]) ?? fallback;
}
