import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'crypto';
import { Wallet } from 'xrpl';
import { getTrading, setTrading } from '@/lib/tradingStore';

export type KeyEnvelope = {
  key_id: string;
  algo: 'ed25519';
  address: string;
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

export async function generateEnvelope(): Promise<{ address: string; publicKey: string }> {
  const key = kek();
  if (!key) throw new Error('SIGNER_KEK missing');

  const wallet = Wallet.generate('ed25519');
  const seed = Buffer.from(wallet.seed || '', 'utf8');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const keyId = randomBytes(8).toString('hex');
  cipher.setAAD(Buffer.from(keyId + '|' + wallet.address));
  const ct = Buffer.concat([cipher.update(seed), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: KeyEnvelope = {
    key_id: keyId,
    algo: 'ed25519',
    address: wallet.address,
    public_key: wallet.publicKey,
    kek_id: 'SIGNER_KEK',
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: ct.toString('hex'),
    created_at: new Date().toISOString(),
  };

  await setTrading('key_envelope', envelope);
  await setTrading('signer', {
    signingEnabled: false,
    keyAuthorized: false,
    keyId,
    publicKey: wallet.publicKey,
    address: wallet.address,
  });
  return { address: wallet.address, publicKey: wallet.publicKey };
}

export async function loadPublicKey(): Promise<{ address: string | null; publicKey: string | null }> {
  const env = await getTrading('key_envelope', null);
  return { address: env?.address || null, publicKey: env?.public_key || null };
}

export function decryptSeed(envelope: KeyEnvelope): string {
  const key = kek();
  if (!key) throw new Error('SIGNER_KEK missing');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
  decipher.setAAD(Buffer.from(envelope.key_id + '|' + envelope.address));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(envelope.ct, 'hex')), decipher.final()]).toString('utf8');
}
