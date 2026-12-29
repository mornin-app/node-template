// Written by `npm run mornin:sync`. Do not edit: your changes would be lost.

import type { EventDefinition, NodeDefinition } from "../mornin/types.ts";

export const nodes: NodeDefinition[] = [
  {
    "key": "hello",
    "label": "Hello World",
    "description": "Writes a greeting for the given name.",
    "method": "POST",
    "path": "/hello",
    "timeoutMs": 15000,
    "context": [],
    "outputField": true,
    "fields": [
      {
        "key": "name",
        "label": "Name",
        "kind": "text",
        "required": true
      }
    ],
    "outputs": [
      {
        "key": "success",
        "label": "Greeted",
        "kind": "success"
      },
      {
        "key": "failed",
        "label": "Not greeted",
        "kind": "failure"
      }
    ],
    "data": [
      {
        "key": "greeting",
        "label": "Greeting",
        "type": "string",
        "path": "message",
        "required": true,
        "outputs": [
          "success"
        ]
      }
    ]
  }
];

export const events: EventDefinition[] = [];
