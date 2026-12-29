import type { NodeTypes } from "../generated/types.ts";
import type { Accepted, LongJob, RequestContext } from "./types.ts";

export { accepted, RetryLater } from "./types.ts";

type Key = keyof NodeTypes;

type Extra<K extends Key> = NodeTypes[K]["longRunning"] extends true
  ? LongJob<NodeTypes[K]["reply"]>
  : object;

type Result<K extends Key> = NodeTypes[K]["longRunning"] extends true
  ? NodeTypes[K]["reply"] | Accepted
  : NodeTypes[K]["reply"];

/** The function behind one node: typed fields in, one of the node's outputs out. */
export type NodeHandler<K extends Key> = (
  request: RequestContext & Extra<K> & { fields: NodeTypes[K]["fields"] },
) => Result<K> | Promise<Result<K>>;
