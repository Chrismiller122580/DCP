import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'crypto';
import { getTrading, setTrading } from '@/lib/tradingStore';

export type KeyEnvelope = {
  key_id: string;
  algo: 'ed25519';
  public_key: string;
  kek_id: string;
  iv: string;
  tag: string;
  ct: string;
  created_at: string;
};

function kek() {
  const raw = process.env.SIGNER_KEK;
  if (!raw) return null;
  return createHash('sha256').update(raw).digest();
}

export async function generateEnvelope(): Promise<{ envelope: KeyEnvelope; publicKey: string }> {
  const key = kek();
  if (!key) throw new Error('SIGNER_KEK missing');

  const seed = randomBytes(32);
  const publicKey = createHash('sha256').update(seed).digest('hex');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const keyId = randomBytes(8).toString('hex');
  cipher.setAAD(Buffer.from(keyId));
  const ct = Buffer.concat([cipher.update(seed), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: KeyEnvelope = {
    key_id: keyId,
    algo: 'ed25519',
    public_key: publicKey,
    kek_id: 'SIGNER_KEK',
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: ct.toString('hex'),
    created_at: new Date().toISOString(),
  };

  await setTrading('key_envelope', envelope);
  await setTrading('signer', { signingEnabled: false, keyAuthorized: false, keyId, publicKey });
  return { envelope, publicKey };
}

export async function loadPublicKey(): Promise<string | null> {
  const env = await getTrading('key_envelope', null);
  return env?.public_key || null;
}

export function decryptSeed(envelope: KeyEnvelope): Buffer {
  const key = kek();
  if (!key) throw new Error('SIGNER_KEK missing');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
  decipher.setAAD(Buffer.from(envelope.key_id));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(envelope.ct, 'hex')), decipher.final()]);
}
