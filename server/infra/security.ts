import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';

export type InfraRole = 'admin' | 'operator' | 'viewer';

export interface AuthPrincipal {
  sub: string;
  role: InfraRole;
  exp: number;
}

// Runtime cryptographic keys: derived from env when provided, otherwise ephemeral random 32-byte key in memory.
const EPHEMERAL_MASTER_KEY = crypto.randomBytes(32);
const EPHEMERAL_JWT_KEY = crypto.randomBytes(32);

function getVaultKey(): Buffer {
  const raw = (process.env.INFRA_MASTER_KEY || '').trim();
  if (!raw) return EPHEMERAL_MASTER_KEY;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

function getTokenSigningKey(): Buffer {
  const raw = (process.env.INFRA_JWT_SECRET || process.env.DJANGO_SECRET_KEY || '').trim();
  if (!raw) return EPHEMERAL_JWT_KEY;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function getSecurityRuntimeSummary() {
  return {
    vaultPersistent: Boolean((process.env.INFRA_MASTER_KEY || '').trim()),
    jwtPersistent: Boolean((process.env.INFRA_JWT_SECRET || process.env.DJANGO_SECRET_KEY || '').trim()),
  };
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(payload: string): { ok: true; value: string } | { ok: false; error: string } {
  if (!payload) return { ok: true, value: '' };
  if (!payload.startsWith('v1:')) return { ok: false, error: 'Unsupported ciphertext format' };
  const parts = payload.split(':');
  if (parts.length !== 4) return { ok: false, error: 'Malformed ciphertext' };
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const data = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getVaultKey(), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]);
    return { ok: true, value: out.toString('utf8') };
  } catch {
    return { ok: false, error: 'key_rotation_needed' };
  }
}

export function maskSecret(rawOrEncrypted: string, isEncrypted = false): string {
  if (!rawOrEncrypted) return '';
  let plain = rawOrEncrypted;
  if (isEncrypted) {
    const dec = decryptSecret(rawOrEncrypted);
    if (!dec.ok) return '••••(rotated)';
    plain = dec.value;
  }
  if (!plain) return '';
  if (plain.length <= 4) return '••••';
  return `••••${plain.slice(-4)}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function timingSafeEqualsText(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function signInfraToken(sub: string, role: InfraRole, ttlSeconds = 43200): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      role,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSigningKey())
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export function verifyInfraToken(token: string): AuthPrincipal | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getTokenSigningKey())
    .update(`${header}.${payload}`)
    .digest('base64url');
  const bSig = Buffer.from(sig, 'utf8');
  const bExp = Buffer.from(expectedSig, 'utf8');
  if (bSig.length !== bExp.length || !crypto.timingSafeEqual(bSig, bExp)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AuthPrincipal;
    if (!parsed.role || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const ROLE_WEIGHT: Record<InfraRole, number> = {
  viewer: 1,
  operator: 2,
  admin: 3,
};

export function hasRoleAtLeast(actual: InfraRole, required: InfraRole): boolean {
  return (ROLE_WEIGHT[actual] || 0) >= (ROLE_WEIGHT[required] || 99);
}

// ---- SSRF & Path Confinement ----
const METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 0) return true;
  return false;
}

export function validateExternalUrl(
  rawUrl: string,
  options: { allowInternalScheme?: boolean; blockPrivateAlways?: boolean } = {}
): { ok: true; normalized: string; hostname: string } | { ok: false; error: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'URL is required' };
  if (options.allowInternalScheme && trimmed === 'internal://kinetix-studio-mcp') {
    return { ok: true, normalized: trimmed, hostname: 'kinetix-studio-mcp' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL syntax' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http and https URLs are permitted' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) return { ok: false, error: 'Missing hostname' };
  if (METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    return { ok: false, error: 'Link-local / cloud metadata hosts are blocked by SSRF policy' };
  }

  const allowList = (process.env.MCP_ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const explicitlyAllowed = allowList.includes(host);

  const isLocalHostName = host === 'localhost' || host === '::1' || host === '[::1]';
  const ipKind = net.isIP(host);
  const isPrivate =
    isLocalHostName || (ipKind === 4 && isPrivateIpv4(host)) || (ipKind === 6 && (host === '::1' || host.toLowerCase().startsWith('fc') || host.toLowerCase().startsWith('fd') || host.toLowerCase().startsWith('fe80')));

  if (options.blockPrivateAlways && isPrivate && !explicitlyAllowed) {
    return { ok: false, error: 'Private or loopback destinations are blocked by SSRF policy' };
  }

  const allowLocalInDev =
    process.env.NODE_ENV !== 'production' || process.env.INFRA_ALLOW_LOCAL_PROBES === 'true';

  if (isPrivate && !explicitlyAllowed && !allowLocalInDev) {
    return { ok: false, error: 'Private/loopback hosts require MCP_ALLOWED_HOSTS allowlist in production' };
  }

  if (allowList.length > 0 && !explicitlyAllowed) {
    return { ok: false, error: `Host "${host}" is not in MCP_ALLOWED_HOSTS allowlist` };
  }

  return { ok: true, normalized: parsed.toString(), hostname: host };
}

export function validateDbHost(rawHost: string): { ok: true; host: string } | { ok: false; error: string } {
  const host = (rawHost || '').trim().toLowerCase();
  if (!host || host.length > 253) return { ok: false, error: 'Invalid database host' };
  if (METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    return { ok: false, error: 'Cloud metadata addresses are blocked' };
  }
  if (!/^[a-z0-9.\-:[\]]+$/.test(host)) {
    return { ok: false, error: 'Host contains disallowed characters' };
  }
  return { ok: true, host };
}

export function resolveConfinedFile(
  baseDir: string,
  fileName: string,
  allowedExtensions: string[] = ['db']
): string | null {
  const safeExts = allowedExtensions.map((e) => e.replace(/[^a-zA-Z0-9]/g, '')).filter(Boolean);
  if (safeExts.length === 0) return null;
  const re = new RegExp(`^[a-zA-Z0-9_-]{1,64}\\.(?:${safeExts.join('|')})$`);
  if (!re.test(fileName)) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
  return resolvedTarget;
}

export function redactSensitiveText(text: string): string {
  if (!text) return '';
  return text
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_GEMINI_KEY]')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]{12,}/gi, '$1[REDACTED_TOKEN]');
}
