/** XRPL issued-currency amounts allow at most 16 significant digits. */
export const XRPL_IOU_MAX_PRECISION = 16;
export const XRPL_IOU_MIN_EXPONENT = -96;
export const XRPL_IOU_MAX_EXPONENT = 80;

export type IssuedAmount = {
  currency: string;
  issuer: string;
  value: string;
};

function stripTrailingZeros(digits: string): string {
  return digits.replace(/0+$/, '') || '0';
}

function expandScientific(raw: string): string {
  const match = raw.trim().match(/^([+-]?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i);
  if (!match) return raw.trim();
  const sign = match[1] === '-' ? '-' : '';
  const whole = match[2];
  const frac = match[3] || '';
  const exp = Number(match[4]);
  const digits = whole + frac;
  const point = whole.length + exp;
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

function parseDecimalParts(value: string): { negative: boolean; digits: string; exponent: number } | null {
  const expanded = expandScientific(value.trim());
  const match = expanded.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const negative = match[1] === '-';
  const whole = match[2].replace(/^0+/, '') || '0';
  const frac = match[3] || '';
  if (whole === '0' && !/[1-9]/.test(frac)) {
    return { negative: false, digits: '0', exponent: 0 };
  }
  if (whole !== '0') {
    const digits = stripTrailingZeros(whole + frac);
    return { negative, digits, exponent: whole.length - 1 };
  }
  const leading = frac.match(/^0*/)?.[0].length || 0;
  const digits = stripTrailingZeros(frac.slice(leading));
  return { negative, digits, exponent: -(leading + 1) };
}

export function iouSignificantDigits(value: string): number {
  const parts = parseDecimalParts(value);
  if (!parts || parts.digits === '0') return 0;
  return parts.digits.length;
}

export function iouExponent(value: string): number {
  const parts = parseDecimalParts(value);
  if (!parts || parts.digits === '0') return 0;
  return parts.exponent - (XRPL_IOU_MAX_PRECISION - 1);
}

function digitsToDecimal(digits: string, exponent: number, negative: boolean): string {
  const sign = negative ? '-' : '';
  const point = exponent + 1;
  if (point <= 0) {
    const frac = `${'0'.repeat(-point)}${digits}`.replace(/0+$/, '');
    return frac ? `${sign}0.${frac}` : '0';
  }
  if (point >= digits.length) {
    return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  }
  const whole = digits.slice(0, point);
  const frac = digits.slice(point).replace(/0+$/, '');
  return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

function roundDigitString(digits: string, exponent: number): { digits: string; exponent: number } {
  if (digits.length <= XRPL_IOU_MAX_PRECISION) {
    return { digits: stripTrailingZeros(digits), exponent };
  }
  const keep = digits.slice(0, XRPL_IOU_MAX_PRECISION);
  const next = digits.charCodeAt(XRPL_IOU_MAX_PRECISION) - 48;
  let rounded = keep;
  let nextExponent = exponent;
  if (next >= 5) {
    const bumped = (BigInt(keep) + BigInt(1)).toString();
    if (bumped.length > XRPL_IOU_MAX_PRECISION) {
      rounded = bumped.slice(0, XRPL_IOU_MAX_PRECISION);
      nextExponent += 1;
    } else {
      rounded = bumped.padStart(XRPL_IOU_MAX_PRECISION, '0');
    }
  }
  return { digits: stripTrailingZeros(rounded), exponent: nextExponent };
}

/**
 * Round an issued-currency amount to XRPL's 16 significant digits.
 * Returns a decimal string the binary codec will accept for OfferCreate.
 */
export function roundXrplIou(value: number | string): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('IOU amount is not a finite number');
    if (value === 0) return '0';
    return roundXrplIou(value.toExponential(XRPL_IOU_MAX_PRECISION - 1));
  }

  const parts = parseDecimalParts(String(value));
  if (!parts) throw new Error('IOU amount is not a decimal');
  if (parts.digits === '0') return '0';

  const rounded = roundDigitString(parts.digits, parts.exponent);
  const codecExponent = rounded.exponent - (XRPL_IOU_MAX_PRECISION - 1);
  if (codecExponent < XRPL_IOU_MIN_EXPONENT) return '0';
  if (codecExponent > XRPL_IOU_MAX_EXPONENT) {
    throw new Error('IOU exponent out of range');
  }
  return digitsToDecimal(rounded.digits, rounded.exponent, parts.negative);
}

export function issuedAmount(currency: string, issuer: string, value: number | string): IssuedAmount {
  return { currency, issuer, value: roundXrplIou(value) };
}

export function iouAmountIsSafe(value: string): boolean {
  try {
    const rounded = roundXrplIou(value);
    if (rounded !== value && roundXrplIou(value) !== roundXrplIou(rounded)) return false;
    const digits = iouSignificantDigits(value);
    if (digits > XRPL_IOU_MAX_PRECISION) return false;
    if (digits === 0) return value === '0' || Number(value) === 0;
    const codecExponent = iouExponent(value);
    return codecExponent >= XRPL_IOU_MIN_EXPONENT && codecExponent <= XRPL_IOU_MAX_EXPONENT;
  } catch {
    return false;
  }
}
