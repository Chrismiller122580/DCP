import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'crypto';
import { Wallet } from 'xrpl';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { memberEnvelopeKey } from '@/lib/memberAuto';
import type { KeyEnvelope } from '@/lib/signer/key';

const OWNER_ENVELOPE_KEY = 'key_envelope';

function kek() {
  const raw = process.env.SIGNER_KEK;
  if (!raw) return null;
  return createHash('sha256').update(raw).digest();
}

function memberAad(memberId: string, keyId: string, address: string): Buffer {
  return Buffer.from(`${keyId}|${address}|member:${memberId}`);
}

export async function generateMemberEnvelope(memberId: string): Promise<{ address: string; publicKey: string }> {
  const key = kek();
  if (!key) throw new Error('SIGNER_KEK missing');

  const existing = await loadMemberEnvelope(memberId);
  if (existing) {
    return { address: existing.address, publicKey: existing.public_key };
  }

  const wallet = Wallet.generate();
  const seed = Buffer.from(wallet.seed || '', 'utf8');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const keyId = randomBytes(8).toString('hex');
  cipher.setAAD(memberAad(memberId, keyId, wallet.address));
  const ct = Buffer.concat([cipher.update(seed), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: KeyEnvelope = {
    key_id: keyId,
    algo: 'secp256k1',
    address: wallet.address,
    public_key: wallet.publicKey,
    kek_id: 'SIGNER_KEK',
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: ct.toString('hex'),
    created_at: new Date().toISOString(),
  };

  await setTrading(memberEnvelopeKey(memberId), envelope);
  return { address: wallet.address, publicKey: wallet.publicKey };
}

export async function loadMemberEnvelope(memberId: string): Promise<KeyEnvelope | null> {
  const env = await getTrading(memberEnvelopeKey(memberId), null);
  if (!env || typeof env !== 'object' || !env.address || !env.ct) return null;
  return env as KeyEnvelope;
}

export async function loadMemberPublicKey(memberId: string): Promise<{ address: string | null; publicKey: string | null }> {
  const env = await loadMemberEnvelope(memberId);
  return { address: env?.address || null, publicKey: env?.public_key || null };
}

export function decryptMemberSeed(memberId: string, envelope: KeyEnvelope): string {
  const key = kek();
  if (!key) throw new Error('SIGNER_KEK missing');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
  decipher.setAAD(memberAad(memberId, envelope.key_id, envelope.address));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(envelope.ct, 'hex')), decipher.final()]).toString('utf8');
}

export async function loadOwnerEnvelopeUntouched(): Promise<KeyEnvelope | null> {
  const env = await getTrading(OWNER_ENVELOPE_KEY, null);
  if (!env || typeof env !== 'object') return null;
  return env as KeyEnvelope;
}
