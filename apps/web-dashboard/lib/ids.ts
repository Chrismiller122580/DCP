import { randomBytes } from 'crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomToken(bytes = 16): string {
  return randomBytes(bytes).toString('hex');
}

export function randomMemberId(): string {
  return randomBytes(8).toString('hex');
}

export function randomCode(len = 6): string {
  const alphabet = CODE_ALPHABET;
  const buf = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[buf[i] % alphabet.length];
  return out;
}

export function safeMemberId(value: string): boolean {
  return /^[a-zA-Z0-9]{8,32}$/.test(value);
}
