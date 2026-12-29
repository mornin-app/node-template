// Written by `npm run mornin:sync`. Do not edit: your changes would be lost.

import type { NodeHandler } from "../mornin/node.ts";
import type { NodeTypes } from "./types.ts";
import node_hello from "../nodes/hello.ts";

export const handlers: { [K in keyof NodeTypes]: NodeHandler<K> } = {
  hello: node_hello,
};
