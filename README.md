# Aurels SDK

TypeScript and Python clients for the Aurels v1 authorization and execution permit API. Use them in the trusted process that dispatches your agent's tools.

The SDKs submit the action for authorization, wait for human approval when required, and claim the one-time execution permit before invoking the registered tool or callback. The control plane supplies policy, approvals and audit records. The [Aurels website](https://aurels.dev/) describes the control plane.

## Build and install

Clone this repository. The TypeScript package requires Node.js 22 or later. The Python package requires Python 3.11 or later. Both clients have zero third-party runtime dependencies.

**TypeScript**

```sh
cd packages/sdk
npm ci
npm pack
```

Install the resulting `aurels-sdk-0.1.0.tgz` in your application with `npm install /path/to/aurels-sdk-0.1.0.tgz`. Use `import { Aurels, createGuardedExecutor } from "@aurels/sdk"`.

**Python**

With a virtual environment active, run this from the repository root.

```sh
python -m pip install ./packages/sdk-python
```

Use `from aurels_control_plane import Aurels`. Both packages are distributed from source here.

## Protected Notes demo

The TypeScript and Python examples both write a local note after claiming a permit. They then ask to write a note labeled for an external destination, expect a policy block, and check that the file still contains only the first note.

To connect to an Aurels installation, create an operator API key and bind it to a registered agent. Stage and activate these policies for that agent, using provider `local`, operation `notes.append` and category `write`.

| Decision | Condition |
| --- | --- |
| `ALLOW` | Match the registered agent, provider, operation and category |
| `BLOCK` | Same scope, with `action.parameters.destination` equal to `external` |

Set the following in the demo process environment.

| Variable | Value |
| --- | --- |
| `AURELS_API_URL` | Base URL of your Aurels control plane |
| `AURELS_API_KEY` | Operator key bound to the test agent |
| `AURELS_AGENT_ID` | Exact registered agent ID |
| `AURELS_EXAMPLE_OUTPUT` | Path to a new file in a writable directory, different for each run |

From the repository root, run either example. The TypeScript build writes the SDK to `packages/sdk/dist`.

```sh
npm --prefix packages/sdk run build
node examples/protected-notes/protected-notes.mjs
```

```sh
python examples/protected-notes/protected_notes.py
```

A successful run reports one local write and one blocked write. Find the two decisions by agent ID in your Aurels dashboard.

## Verify locally

Build the TypeScript package and install the Python package first. These commands use a loopback API fixture and require no Aurels account or credentials.

```sh
python -m unittest discover -s packages/sdk-python/tests
node --test tests/protected-notes.test.mjs
```

The demo test checks the request sent to the permit endpoint, confirms the output file does not exist at claim time, and verifies that only the allowed note is written. Set `AURELS_PYTHON` to your virtual environment's Python executable if it differs from `python` on your path.

## License

The SDKs and examples in this repository are licensed under [Apache‑2.0](LICENSE).
