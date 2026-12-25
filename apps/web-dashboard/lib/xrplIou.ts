/** XRPL issued-currency amounts allow at most 16 significant digits. */
export const XRPL_IOU_SIGNIFICANT_DIGITS = 16;

export type FormatXrplIouOptions = {
  /** Truncate extra digits toward zero instead of rounding half-up. */
  roundDown?: boolean;
};

type DecimalParts = {
  negative: boolean;
  digits: string;
  /** Power of ten applied to `digits` as an integer significand. */
  exp: number;
};

function parseDecimal(raw: string): DecimalParts | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  const match = text.match(/^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/);
  if (!match) return null;
  const negative = match[1] === '-';
  const whole = match[2] ?? '';
  const frac = match[3] ?? match[4] ?? '';
  const sci = match[5] ? Number(match[5]) : 0;
  if (!Number.isFinite(sci)) return null;
  const digits = `${whole}${frac}`.replace(/^0+/, '');
  if (!digits) return { negative: false, digits: '0', exp: 0 };
  return { negative, digits, exp: sci - frac.length };
}

function fromNumber(value: number): DecimalParts | null {
  if (!Number.isFinite(value)) return null;
  if (Object.is(value, -0) || value === 0) return { negative: false, digits: '0', exp: 0 };
  return parseDecimal(value.toString());
}

function incrementDigits(digits: string): string {
  const chars = digits.split('');
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    if (chars[i] !== '9') {
      chars[i] = String(Number(chars[i]) + 1);
      return chars.join('');
    }
    chars[i] = '0';
  }
  return `1${chars.join('')}`;
}

function roundSignificant(parts: DecimalParts, roundDown: boolean): DecimalParts {
  if (parts.digits === '0') return parts;
  if (parts.digits.length <= XRPL_IOU_SIGNIFICANT_DIGITS) return parts;
  const kept = parts.digits.slice(0, XRPL_IOU_SIGNIFICANT_DIGITS);
  const rest = parts.digits.slice(XRPL_IOU_SIGNIFICANT_DIGITS);
  let digits = kept;
  let exp = parts.exp + rest.length;
  if (!roundDown && (rest[0] || '0') >= '5') {
    digits = incrementDigits(kept);
    if (digits.length > XRPL_IOU_SIGNIFICANT_DIGITS) {
      digits = digits.slice(0, XRPL_IOU_SIGNIFICANT_DIGITS);
      exp += 1;
    }
  }
  digits = digits.replace(/0+$/, '') || '0';
  if (digits === '0') return { negative: false, digits: '0', exp: 0 };
  return { negative: parts.negative, digits, exp };
}

function renderDecimal(parts: DecimalParts): string {
  if (parts.digits === '0') return '0';
  const sign = parts.negative ? '-' : '';
  const { digits, exp } = parts;
  if (exp >= 0) return `${sign}${digits}${'0'.repeat(exp)}`;
  const point = digits.length + exp;
  if (point > 0) {
    const whole = digits.slice(0, point);
    const frac = digits.slice(point).replace(/0+$/, '');
    return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
  }
  const frac = `${'0'.repeat(-point)}${digits}`.replace(/0+$/, '');
  return `${sign}0.${frac}`;
}

function stripTrailingZeros(text: string): string {
  if (!text.includes('.')) return text.replace(/^(-?)0+(\d)/, '$1$2') || '0';
  return text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

/**
 * Format an issued-currency amount so XRPL will accept it.
 * Values with more than 16 significant digits are rounded (or truncated when `roundDown`).
 */
export function formatXrplIouValue(value: string | number, opts: FormatXrplIouOptions = {}): string {
  const parts = typeof value === 'number' ? fromNumber(value) : parseDecimal(String(value));
  if (!parts) {
    const fallback = Number(value);
    if (!Number.isFinite(fallback)) return '0';
    return formatXrplIouValue(fallback.toString(), opts);
  }
  return stripTrailingZeros(renderDecimal(roundSignificant(parts, opts.roundDown === true)));
}

export function iouSignificantDigitCount(value: string | number): number {
  const formatted = formatXrplIouValue(value, { roundDown: true });
  const parts = parseDecimal(formatted);
  if (!parts || parts.digits === '0') return 1;
  return parts.digits.replace(/0+$/, '').length || 1;
}

type IssuedAmount = { currency?: unknown; issuer?: unknown; value?: unknown };

function isIssuedAmount(field: unknown): field is IssuedAmount {
  return !!field && typeof field === 'object' && 'value' in (field as object) && 'currency' in (field as object);
}

/** Rewrite OfferCreate TakerPays / TakerGets issued-currency values to XRPL's 16-digit cap. */
export function normalizeOfferCreateIouAmounts<T extends { TakerPays?: unknown; TakerGets?: unknown }>(
  tx: T,
  opts: FormatXrplIouOptions = { roundDown: true },
): T {
  const next = { ...tx };
  if (isIssuedAmount(next.TakerPays) && next.TakerPays.value != null && next.TakerPays.value !== '') {
    next.TakerPays = { ...next.TakerPays, value: formatXrplIouValue(String(next.TakerPays.value), opts) };
  }
  if (isIssuedAmount(next.TakerGets) && next.TakerGets.value != null && next.TakerGets.value !== '') {
    next.TakerGets = { ...next.TakerGets, value: formatXrplIouValue(String(next.TakerGets.value), opts) };
  }
  return next;
}
