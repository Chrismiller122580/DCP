export type DeskRules = { min24hMove: number; minVolumePace: number; maxSpreadPct: number };

function grab(re: RegExp, text: string): number | null {
  const match = text.match(re);
  return match ? Number(match[1]) : null;
}

export function decodeCurrency(code: string) {
  if (!code || code.length <= 3) return code.toUpperCase();
  try {
    const name = Buffer.from(code, 'hex').toString('utf8').replace(/\0/g, '').trim();
    return (name || code).toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

export function scanFails(reason: string, rules: DeskRules) {
  const move24 = grab(/24h move\s+([+-]?[0-9.]+)%/i, reason) ?? grab(/24h\s+([+-]?[0-9.]+)%/i, reason);
  const move4 = grab(/4h ago,\s*([+-]?[0-9.]+)%/i, reason);
  const move = move24 ?? move4;
  const pace = grab(/vol pace\s+([0-9.]+)x/i, reason);
  const spread = grab(/(?:book\s+)?spread\s+([0-9.]+)%/i, reason);
  const fails: string[] = [];
  if (move == null && pace == null && spread == null) fails.push('scan has no numbers');
  if (move != null && move < rules.min24hMove) fails.push(`move ${move}% under ${rules.min24hMove}%`);
  if (move != null && move > 20) fails.push(`move ${move}% over 20%`);
  if (pace != null && pace < rules.minVolumePace) fails.push(`volume ${pace}x under ${rules.minVolumePace}x`);
  if (spread != null && spread > rules.maxSpreadPct) fails.push(`spread ${spread}% over ${rules.maxSpreadPct}%`);
  return fails;
}

export function num(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function botRulesFromReasons(reasons: { reason?: string }[]): Partial<DeskRules> {
  const text = reasons.map((row) => row?.reason || '').join('\n');
  const moves = [...text.matchAll(/outside \+([0-9.]+) to \+([0-9.]+)%/gi)];
  const spreads = [...text.matchAll(/spread[^>\n]{0,40}>\s*([0-9.]+)%/gi)].map((m) => Number(m[1]));
  const vols = [...text.matchAll(/vol pace\s+[0-9.]+x\s*<\s*([0-9.]+)x/gi)].map((m) => Number(m[1]));
  return {
    min24hMove: moves.length ? Number(moves[0][1]) : undefined,
    minVolumePace: vols.length ? Math.max(...vols) : undefined,
    maxSpreadPct: spreads.length ? Math.min(...spreads) : undefined,
  };
}

export function stricter(desk: DeskRules, bot: Partial<DeskRules>): DeskRules {
  return {
    min24hMove: Math.max(0, desk.min24hMove, bot.min24hMove ?? desk.min24hMove),
    minVolumePace: Math.max(desk.minVolumePace, bot.minVolumePace ?? desk.minVolumePace),
    maxSpreadPct: Math.min(desk.maxSpreadPct, bot.maxSpreadPct ?? desk.maxSpreadPct),
  };
}
