import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env, execPath } from "node:process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

async function checkDemo(executable, script, label) {
  const directory = await mkdtemp(join(tmpdir(), "aurels-notes-"));
  const target = join(directory, "notes.txt");
  const requests = [];
  let authorized;
  const permit = { permit_id: "local-test-permit" };

  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    try {
      assert.equal(request.headers["x-api-key"], "sdk-demo-fixture");
      const body = JSON.parse(raw);
      requests.push(request.url);
      let result;
      if (request.url === "/api/v1/authorize") {
        assert.equal(body.agent.id, "notes-demo");
        assert.equal(body.action.operation, "notes.append");
        if (body.action.parameters.destination === "local") {
          authorized = body;
          result = { decision: "ALLOW", matched_policies: [{ decision: "ALLOW" }], execution_permit: permit };
        } else {
          assert.equal(body.action.parameters.destination, "external");
          result = { decision: "BLOCK", reasons: ["external destination"] };
        }
      } else {
        assert.equal(request.url, "/api/v1/permits/verify");
        assert.deepEqual(body.request, authorized);
        assert.deepEqual(body.permit, permit);
        await assert.rejects(readFile(target), { code: "ENOENT" });
        result = { valid: true };
      }
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
    } catch (error) {
      response.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: error.message }));
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const example = fileURLToPath(new URL(`../examples/protected-notes/${script}`, import.meta.url));
    const child = spawn(executable, [example], {
      env: {
        ...env,
        AURELS_API_URL: `http://127.0.0.1:${server.address().port}`,
        AURELS_API_KEY: "sdk-demo-fixture",
        AURELS_AGENT_ID: "notes-demo",
        AURELS_EXAMPLE_OUTPUT: target,
      },
      stdio: ["ignore", "ignore", "pipe"],
      timeout: 15_000,
      windowsHide: true,
    });
    let errors = "";
    child.stderr.on("data", (chunk) => { errors += chunk; });
    const [code] = await once(child, "close");
    assert.equal(code, 0, errors);
    assert.deepEqual(requests, ["/api/v1/authorize", "/api/v1/permits/verify", "/api/v1/authorize"]);
    assert.equal(await readFile(target, "utf8"), `${label} SDK dispatched after the permit claim.`);
    await unlink(target);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("TypeScript demo writes only after the permit claim", () =>
  checkDemo(execPath, "protected-notes.mjs", "TypeScript"));

test("Python demo writes only after the permit claim", () =>
  checkDemo(env.AURELS_PYTHON ?? "python", "protected_notes.py", "Python"));
