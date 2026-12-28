"""Run with an agent-bound credential and the Community notes policies."""

import os
from pathlib import Path

from aurels_control_plane import Aurels, AurelsDenied


def main():
    client = Aurels(os.environ["AURELS_API_KEY"], os.environ["AURELS_API_URL"])
    target = Path(os.environ["AURELS_EXAMPLE_OUTPUT"])

    def request(destination, text):
        return {
            "agent": {"id": os.environ["AURELS_AGENT_ID"]},
            "action": {
                "provider": "local", "operation": "notes.append", "category": "write",
                "parameters": {"destination": destination, "text": text},
            },
        }

    def write_note(parameters):
        with target.open("x", encoding="utf-8") as output:
            output.write(parameters["text"])

    note = "Python SDK dispatched after the permit claim."
    client.protect(request("local", note), write_note)
    try:
        client.protect(request("external", "This must not be written"), write_note)
    except AurelsDenied:
        assert target.read_text(encoding="utf-8") == note
    else:
        raise RuntimeError("Expected Aurels to deny the external destination")
    print("Python SDK: local write executed; external write blocked")


if __name__ == "__main__":
    main()
