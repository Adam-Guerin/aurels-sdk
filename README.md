# Aurels SDK

TypeScript and Python clients for the Aurels v1 authorization and execution permit API. Use them in the trusted process that dispatches your agent's tools.

The SDKs submit the action for authorization, wait for human approval when required, and claim the one-time execution permit before invoking the registered tool or callback. The control plane supplies policy, approvals and audit records. The [Aurels website](https://aurels.dev/) describes the control plane.

## Build and install

The TypeScript package requires Node.js 22 or later. The Python package requires Python 3.11 or later. Both clients have zero third-party runtime dependencies.

Install the clients from npm and PyPI. The [GitHub release](https://github.com/Adam-Guerin/aurels-sdk/releases/tag/v0.1.0) also contains the original release archives.

```sh
npm install @adamguerin/sdk@0.1.0
python -m pip install aurels-control-plane==0.1.0
```

For Python, use an activated virtual environment. Import `Aurels` and `createGuardedExecutor` from `@adamguerin/sdk`, or use `from aurels_control_plane import Aurels`.

To build from a source checkout, run `npm --prefix packages/sdk ci`, then `npm pack ./packages/sdk` from the repository root. For Python, run `python -m pip install ./packages/sdk-python`.

## Protected Notes demo

The TypeScript and Python examples both write a local note after claiming a permit. They then ask to write a note labeled for an external destination, expect a policy block, and check that the file still contains only the first note.

Start [Aurels Community v0.1.0](https://github.com/Adam-Guerin/aurels-community/releases/tag/v0.1.0) locally and follow its quickstart to create a workspace. Create a dedicated operator API key and bind it to a registered agent. Stage and activate these policies for that agent, using provider `local`, operation `notes.append` and category `write`.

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

Run either example from the repository root. Install its package into this checkout or the active Python environment first. Each run needs a different, nonexistent output file.

```sh
npm install --no-save --package-lock=false @adamguerin/sdk@0.1.0
node examples/protected-notes/protected-notes.mjs
```

```sh
python examples/protected-notes/protected_notes.py
```

A successful run reports one local write and one blocked write. Find the two decisions by agent ID in your Aurels dashboard.

## Verify locally

Install both packages as above before running the tests. These commands use a loopback API fixture and require no Aurels account or credentials.

```sh
python -m unittest discover -s packages/sdk-python/tests
node --test tests/protected-notes.test.mjs
```

The demo test checks the request sent to the permit endpoint, confirms the output file does not exist at claim time, and verifies that only the allowed note is written. Set `AURELS_PYTHON` to your virtual environment's Python executable if it differs from `python` on your path.

## License

The SDKs and examples in this repository are licensed under [Apache‑2.0](LICENSE).
