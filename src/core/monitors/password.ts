import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Per-monitor passwords that protect edit, pause and delete.
 *
 * Stored as `scrypt$<N>$<r>$<p>$<salt b64>$<hash b64>` so the cost parameters
 * can be raised later without breaking existing hashes. No imports from "@/":
 * prisma/seed.ts uses this file too.
 */
const KEY_LEN = 64;
const PARAMS = { N: 16384, r: 8, p: 1 };

export const PASSWORD_MIN_LENGTH = 8;

function scrypt(password: string, salt: Buffer, keyLen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, keyLen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEY_LEN, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const key = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/**
 * Slows down password guessing: after MAX_FAILURES wrong passwords for one
 * monitor within WINDOW_MS, further attempts are refused until the window ends.
 * In-memory, so it resets on restart; that is enough for a single-process app.
 */
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

type Attempts = Map<string, { count: number; firstAt: number }>;
const g = globalThis as unknown as { __alertPasswordAttempts?: Attempts };
const attempts: Attempts = (g.__alertPasswordAttempts ??= new Map());

/** Minutes until the monitor unlocks, or 0 if attempts are allowed. */
export function lockedForMinutes(monitorId: string, now = Date.now()): number {
  const a = attempts.get(monitorId);
  if (!a) return 0;
  if (now - a.firstAt >= WINDOW_MS) {
    attempts.delete(monitorId);
    return 0;
  }
  return a.count >= MAX_FAILURES ? Math.ceil((a.firstAt + WINDOW_MS - now) / 60000) : 0;
}

export function recordFailure(monitorId: string, now = Date.now()): void {
  const a = attempts.get(monitorId);
  if (!a || now - a.firstAt >= WINDOW_MS) attempts.set(monitorId, { count: 1, firstAt: now });
  else a.count += 1;
}

export function clearFailures(monitorId: string): void {
  attempts.delete(monitorId);
}
