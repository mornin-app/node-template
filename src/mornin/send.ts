import { randomUUID } from "node:crypto";
import type { EventTypes } from "../generated/types.ts";
import { signRequest } from "./signature.ts";

const WAITS_MS = [0, 1_000, 5_000, 20_000];

/**
 * Sends one signed JSON request to Mornin. A network problem or a busy answer is
 * tried again a few times; any other refusal is final.
 */
export async function postSigned(
  url: string,
  secret: string,
  payload: unknown,
  headers: Record<string, string> = {},
  waits: readonly number[] = WAITS_MS,
): Promise<void> {
  const target = new URL(url);
  const pathAndQuery = `${target.pathname}${target.search}`;
  const rawBody = JSON.stringify(payload);
  let problem = "";
  for (const wait of waits) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      const response = await fetch(target, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
          // Signed again for each attempt: the time is part of the signature.
          "X-Mornin-Signature": signRequest(secret, { method: "POST", pathAndQuery, rawBody }),
        },
        body: rawBody,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) return;
      problem = `HTTP ${response.status}`;
      const busy = response.status >= 500 || response.status === 429 || response.status === 408;
      if (!busy) break;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`Mornin did not accept the request to ${target.pathname}: ${problem}`);
}

/**
 * Starts the workflows that listen to one of your app's incoming events.
 *
 * `url`, `connection` and `secret` belong to ONE company's connection to your app:
 * that company sees them after it connects the app and gives them to you.
 */
export async function sendEvent<K extends keyof EventTypes>(
  to: { url: string; connection: string; secret: string },
  type: K,
  data: EventTypes[K],
  /** Keep the same id when you repeat an event: a workflow never starts twice for it within 7 days. */
  id: string = randomUUID(),
): Promise<void> {
  const payload = { type, id, occurredAt: new Date().toISOString(), data };
  await postSigned(to.url, to.secret, payload, { "X-Mornin-Connection": to.connection });
}
