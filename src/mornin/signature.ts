import { createHmac, timingSafeEqual } from "node:crypto";

/** How old (or how far in the future) a signed request may be, in seconds. */
export const SIGNATURE_WINDOW_SECONDS = 300;

export interface SignedParts {
  method: string;
  /** Path and query exactly as they arrived, e.g. `/orders/42?limit=10`. */
  pathAndQuery: string;
  /** The body before any JSON parsing. An empty string when there is none. */
  rawBody: string;
}

function hmac(secret: string, timestamp: number, parts: SignedParts): Buffer {
  const text = `${timestamp}.${parts.method.toUpperCase()}.${parts.pathAndQuery}.${parts.rawBody}`;
  return createHmac("sha256", secret).update(text, "utf8").digest();
}

/** The `X-Mornin-Signature` value for a request that YOU send (callbacks, events). */
export function signRequest(
  secret: string,
  parts: SignedParts,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  return `t=${nowSeconds},v1=${hmac(secret, nowSeconds, parts).toString("hex")}`;
}

/**
 * Checks `X-Mornin-Signature: t=<unix seconds>,v1=<hex>[,v1=<hex>]`.
 *
 * While you renew the signing secret, Mornin sends one `v1` for each valid secret:
 * the request is accepted when ANY of them matches yours.
 */
export function verifySignature(
  header: string | undefined,
  secret: string,
  parts: SignedParts,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || secret === "") return false;
  let timestamp: number | null = null;
  const candidates: Buffer[] = [];
  for (const piece of header.split(",")) {
    const [name, value] = piece.trim().split("=", 2);
    if (value === undefined) continue;
    if (name === "t" && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (name === "v1" && /^[0-9a-f]{64}$/.test(value)) candidates.push(Buffer.from(value, "hex"));
  }
  if (timestamp === null || candidates.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > SIGNATURE_WINDOW_SECONDS) return false;

  const expected = hmac(secret, timestamp, parts);
  let matched = false;
  // Every candidate is compared, in constant time, whether or not one already matched.
  for (const candidate of candidates) {
    if (timingSafeEqual(candidate, expected)) matched = true;
  }
  return matched;
}
