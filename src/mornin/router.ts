import { replyBody } from "./reply.ts";
import { postSigned } from "./send.ts";
import { verifySignature } from "./signature.ts";
import { Accepted, RetryLater } from "./types.ts";
import type { AnyReply, LongJob, NodeDefinition, RequestContext } from "./types.ts";

export interface IncomingRequest {
  method: string;
  /** Path and query exactly as they arrived. */
  url: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
}

export interface Answer {
  status: number;
  headers?: Record<string, string>;
  body: Record<string, unknown>;
}

type AnyHandler = (
  request: RequestContext & Partial<LongJob<AnyReply>> & { fields: Record<string, unknown> },
) => unknown;

export interface RouterOptions {
  secret: string;
  nodes: readonly NodeDefinition[];
  /** Node name → its function (`src/generated/routes.ts`). */
  handlers: object;
  /** Replaced in tests. */
  post?: typeof postSigned;
  log?: (line: string) => void;
}

const say = (status: number, message: string): Answer => ({ status, body: { message } });

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function pathMatches(template: string, pathname: string): boolean {
  const expected = template.split("/").filter(Boolean);
  const actual = pathname.split("/").filter(Boolean);
  return (
    expected.length === actual.length &&
    expected.every((part, i) => /^\{\w+\}$/.test(part) || part === actual[i])
  );
}

/** Query values are always text: turn them into what the node declares. */
function fromQuery(node: NodeDefinition, query: URLSearchParams): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const field of node.fields) {
    const value = query.get(field.key);
    if (value === null) continue;
    if (field.kind === "number") fields[field.key] = Number(value);
    else if (field.kind === "toggle") fields[field.key] = value === "true";
    else fields[field.key] = value;
  }
  return fields;
}

/** Fills or refuses missing required fields, so a function can trust its types. */
function checkFields(node: NodeDefinition, fields: Record<string, unknown>): string | null {
  for (const field of node.fields) {
    const value = fields[field.key] ?? undefined;
    if (value === undefined) {
      if (!field.required) delete fields[field.key];
      else if (field.kind === "number" || field.kind === "toggle") {
        return `The field "${field.key}" is missing.`;
      } else fields[field.key] = "";
      continue;
    }
    const wanted =
      field.kind === "number" ? "number" : field.kind === "toggle" ? "boolean" : "string";
    if (typeof value !== wanted || Number.isNaN(value)) {
      return `The field "${field.key}" must be a ${wanted}.`;
    }
  }
  return null;
}

/** Verifies the signature, finds the node, runs its function and builds the answer. */
export function createRouter(options: RouterOptions): (request: IncomingRequest) => Promise<Answer> {
  const { secret, nodes, handlers } = options;
  const post = options.post ?? postSigned;
  const log = options.log ?? console.error;

  return async (request) => {
    const header = (name: string) => {
      const value = request.headers[name];
      return Array.isArray(value) ? value[0] : value;
    };
    const signed = verifySignature(header("x-mornin-signature"), secret, {
      method: request.method,
      pathAndQuery: request.url,
      rawBody: request.rawBody,
    });
    // Nothing about the request is trusted, or even parsed, before this line.
    if (!signed) return say(401, "The request is not signed by Mornin with your signing secret.");

    const url = new URL(request.url, "http://localhost");
    let envelope: Record<string, unknown> = {};
    if (request.method !== "GET") {
      try {
        envelope = asRecord(JSON.parse(request.rawBody));
      } catch {
        return say(400, "The body is not valid JSON.");
      }
    }

    // Two nodes may share a method and a path; then the node's own name decides.
    const matches = nodes.filter(
      (item) => item.method === request.method && pathMatches(item.path, url.pathname),
    );
    const wanted = text(asRecord(envelope.node).key) ?? header("x-mornin-node");
    const node = matches.find((item) => item.key === wanted) ?? matches[0];
    const handler =
      node && Object.hasOwn(handlers, node.key)
        ? ((handlers as Record<string, unknown>)[node.key] as AnyHandler)
        : undefined;
    if (!node || !handler) {
      return say(404, `No node here for ${request.method} ${url.pathname}. Sync the code again.`);
    }

    const fields =
      request.method === "GET"
        ? fromQuery(node, url.searchParams)
        : { ...asRecord(envelope.fields) };
    const problem = checkFields(node, fields);
    if (problem) return say(422, problem);

    const tenant = asRecord(envelope.tenant);
    const requester = asRecord(asRecord(envelope.context).requester);
    const callback = asRecord(envelope.callback);
    const callbackUrl = text(callback.url);
    const context: RequestContext & Partial<LongJob<AnyReply>> = {
      test: header("x-mornin-test") === "1",
      attempt: Number(header("x-mornin-attempt") ?? 1),
      idempotencyKey: header("idempotency-key") ?? "",
      requester: requester as RequestContext["requester"],
      tenant: tenant as RequestContext["tenant"],
      connection: asRecord(asRecord(envelope.connection).fields) as Record<string, string>,
    };
    if (node.maxWaitMinutes !== undefined && callbackUrl !== undefined) {
      context.finish = (reply) =>
        post(callbackUrl, secret, {
          ...replyBody(node, reply),
          token: callback.token,
          status: "done",
        });
      context.progress = (message) =>
        post(callbackUrl, secret, { token: callback.token, status: "progress", message });
    }

    try {
      const result = await handler({ ...context, fields });
      if (result instanceof Accepted) {
        return {
          status: 202,
          body: {
            status: "accepted",
            ...(result.jobId !== undefined ? { jobId: result.jobId } : {}),
          },
        };
      }
      const reply = result as AnyReply;
      return { status: reply.status ?? 200, body: replyBody(node, reply) };
    } catch (error) {
      if (error instanceof RetryLater) {
        return {
          ...say(503, error.message),
          ...(error.afterSeconds !== undefined
            ? { headers: { "Retry-After": String(Math.ceil(error.afterSeconds)) } }
            : {}),
        };
      }
      // The details stay in your log: the answer is visible to the company.
      log(`[${node.key}] ${error instanceof Error ? (error.stack ?? error.message) : error}`);
      return say(500, "The node failed on the app's server.");
    }
  };
}
