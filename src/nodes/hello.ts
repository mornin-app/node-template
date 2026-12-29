import type { NodeHandler } from "../mornin/node.ts";

/** Hello World: writes a greeting for the given name. */
const hello: NodeHandler<"hello"> = ({ fields }) => {
  const name = fields.name.trim();
  if (name === "") {
    return { output: "failed", message: "Name is empty." };
  }
  return { output: "success", data: { greeting: `Hello, ${name}!` } };
};

export default hello;
