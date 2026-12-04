/**
 * Cryptographically strong opaque, URL-safe identifier and token generators.
 * Never derives identifiers from sequential DB integers or PII (name, email, phone, CPF/CNPJ).
 */

function getCryptoApi(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    return globalThis.crypto;
  }
  throw new Error(
    'CSPRNG indisponível neste ambiente: Web Crypto (crypto.getRandomValues) é obrigatório para gerar identificadores opacos.'
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates an opaque, non-sequential, URL-safe identifier using CSPRNG (128 bits of entropy).
 * Suitable for entity IDs, storage keys, and public-safe references without sequential patterns.
 */
export function generateOpaqueId(prefix?: string, byteLength = 16): string {
  const safeByteLen = Math.max(12, Math.min(32, Math.floor(byteLength)));
  const bytes = new Uint8Array(safeByteLen);
  getCryptoApi().getRandomValues(bytes);
  const encoded = bytesToBase64Url(bytes);
  const cleanPrefix = (prefix || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleanPrefix ? `${cleanPrefix}_${encoded}` : encoded;
}

/**
 * Generates a 256-bit (or configurable) cryptographically random hex token
 * for sensitive tracking/reset links.
 */
export function generateOpaqueToken(byteLength = 16): string {
  const safeByteLen = Math.max(16, Math.min(64, Math.floor(byteLength)));
  const bytes = new Uint8Array(safeByteLen);
  getCryptoApi().getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * Masks an email address before writing audit or operational logs.
 */
export function maskEmailForLog(rawEmail?: string | null): string {
  const clean = String(rawEmail || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return '***';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const maskedLocal = local.length <= 2 ? `${local[0] || '*'}*` : `${local.slice(0, 2)}***`;
  return `${maskedLocal}@${domain}`;
}
