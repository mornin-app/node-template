// The shapes behind `src/generated/`. You do not need to edit this file.

export type FieldKind = "text" | "longText" | "number" | "toggle" | "date" | "select" | "email";
export type DataType = "string" | "number" | "boolean" | "date";
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface NodeDefinition {
  key: string;
  label: string;
  description: string;
  method: HttpMethod;
  path: string;
  timeoutMs: number;
  /** Only on a long-running node: how long Mornin waits for the callback. */
  maxWaitMinutes?: number;
  context: string[];
  /** `true`: the `output` you return picks the exit in the workflow. */
  outputField: boolean;
  fields: {
    key: string;
    label: string;
    kind: FieldKind;
    required: boolean;
    options?: string[];
  }[];
  outputs: { key: string; label: string; kind: string }[];
  data: {
    key: string;
    label: string;
    type: DataType;
    path: string;
    required: boolean;
    outputs: string[];
  }[];
}

export interface EventDefinition {
  key: string;
  label: string;
  description: string;
  data: { key: string; label: string; type: DataType }[];
}

/** What a node function answers. The generated types narrow this for each node. */
export interface AnyReply {
  output: string;
  data?: Record<string, unknown>;
  /** One short line people see in the workflow, at most 200 characters. */
  message?: string;
  /** The HTTP status of the answer, 200 by default. */
  status?: number;
}

/** Everything about the request except the fields. */
export interface RequestContext {
  /** `true` when the request comes from the «Try» button of the panel. */
  test: boolean;
  /** 1 for the first delivery, 2 and up when Mornin repeats it. */
  attempt: number;
  /** The SAME for every delivery of one step: see «Repeated deliveries» in the README. */
  idempotencyKey: string;
  /** The person who started the workflow, if this node asks for it. */
  requester: { name?: string; email?: string };
  /** The company that runs the workflow. Not sent with GET requests. */
  tenant: { id?: string; name?: string; locale?: string };
  /** What the company entered while connecting your app, without its secrets. */
  connection: Record<string, string>;
}

/** Added for a long-running node: see «Long jobs» in the README. */
export interface LongJob<Reply> {
  /** Sends the result once the job is done. */
  finish(reply: Reply): Promise<void>;
  /** Shows a short progress note in the workflow. */
  progress(message: string): Promise<void>;
}

export class Accepted {
  readonly jobId: string | undefined;
  constructor(jobId?: string) {
    this.jobId = jobId;
  }
}

/** «I have started»: return this from a long-running node, then call `finish` later. */
export function accepted(jobId?: string): Accepted {
  return new Accepted(jobId);
}

/**
 * Throw this when a service you depend on is down for a moment: Mornin repeats the
 * step later. Any other error ends the step through its «Error» exit.
 */
export class RetryLater extends Error {
  readonly afterSeconds: number | undefined;
  constructor(message: string, afterSeconds?: number) {
    super(message);
    this.name = "RetryLater";
    this.afterSeconds = afterSeconds;
  }
}
