import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from '../../lib/errors.js';

const ALGORITHM = 'aes-256-gcm';

function encryptionKey(encoded: string | undefined): Buffer {
  if (!encoded) {
    throw new AppError(
      503,
      'assistant_credentials_unavailable',
      'Assistant credentials are not configured on this server.',
    );
  }
  const key = Buffer.from(encoded, 'base64');
  if (key.byteLength !== 32) {
    throw new AppError(
      503,
      'assistant_credentials_unavailable',
      'Assistant credential encryption is not configured correctly.',
    );
  }
  return key;
}

export type EncryptedCredential = { ciphertext: string; iv: string; authTag: string };

export function encryptCredential(
  value: string,
  encodedKey: string | undefined,
): EncryptedCredential {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(encodedKey), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptCredential(
  credential: EncryptedCredential,
  encodedKey: string | undefined,
): string {
  const decipher = createDecipheriv(
    ALGORITHM,
    encryptionKey(encodedKey),
    Buffer.from(credential.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(credential.authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(credential.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}
