import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { env } from "node:process";
import { Aurels, createGuardedExecutor } from "../../packages/sdk/dist/index.js";

function required(name) {
  assert.ok(env[name], `Set ${name} before running the demo.`);
  return env[name];
}

const client = new Aurels({
  apiKey: required("AURELS_API_KEY"),
  baseUrl: required("AURELS_API_URL"),
});

const target = required("AURELS_EXAMPLE_OUTPUT");
const dispatch = createGuardedExecutor(client, { id: required("AURELS_AGENT_ID") }, {
  append: {
    provider: "local",
    operation: "notes.append",
    category: "write",
    perform: ({ text }) => writeFile(target, String(text), { flag: "wx", mode: 0o600 }),
  },
});

const note = "TypeScript SDK dispatched after the permit claim.";
await dispatch("append", { destination: "local", text: note });
await assert.rejects(
  dispatch("append", { destination: "external", text: "This must not be written" }),
  /Blocked by Aurels/,
);
assert.equal(await readFile(target, "utf8"), note);
console.log("TypeScript SDK: local write executed; external write blocked");
