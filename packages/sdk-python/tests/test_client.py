import unittest
from unittest.mock import Mock

from aurels_control_plane import Aurels, AurelsDenied, AurelsError


class PermitBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.client = Aurels("test-key")
        self.perform = Mock()
        self.request = {
            "agent": {"id": "fixture"},
            "action": {"provider": "local", "operation": "notes.append", "category": "write",
                       "parameters": {"title": "original"}},
        }

    def test_block_has_no_effect(self):
        self.client._request = Mock(return_value={"decision": "BLOCK"})
        with self.assertRaises(AurelsDenied):
            self.client.protect(self.request, self.perform)
        self.perform.assert_not_called()
        self.assertEqual(self.client._request.call_count, 1)

    def test_missing_explicit_allow_or_accepted_claim_never_calls_tool(self):
        for decision, claim in [
            ({"decision": "ALLOW", "matched_policies": [], "execution_permit": {}}, {"valid": True}),
            ({"decision": "ALLOW", "matched_policies": [{"decision": "ALLOW"}]}, {"valid": True}),
            ({"decision": "ALLOW", "matched_policies": [{"decision": "ALLOW"}],
              "execution_permit": {}}, {"valid": False}),
        ]:
            with self.subTest(decision=decision, claim=claim):
                self.client._request = Mock(side_effect=[decision, claim])
                with self.assertRaises(AurelsError):
                    self.client.protect(self.request, self.perform)
                self.perform.assert_not_called()

    def test_approval_claim_uses_same_arguments_even_when_caller_changes_input(self):
        observed = []
        def exchange(path, payload=None):
            observed.append((path, payload))
            if path == "/api/v1/authorize":
                self.request["action"]["parameters"]["title"] = "new"
                return {"decision": "REQUIRE_APPROVAL", "approval_id": "a",
                        "matched_policies": [{"decision": "ALLOW"}]}
            if path.startswith("/api/v1/approvals/"):
                return {"approval": {"status": "APPROVED", "execution_permit": {"permit_id": "p"}}}
            return {"valid": True}

        self.client._request = Mock(side_effect=exchange)
        self.client.protect(self.request, self.perform)
        self.assertEqual(observed[-1][0], "/api/v1/permits/verify")
        self.assertEqual(observed[0][1], observed[-1][1]["request"])
        self.perform.assert_called_once_with({"title": "original"})

    def test_unsafe_json_is_rejected_before_network(self):
        self.request["action"]["parameters"]["number"] = 2**60
        self.client._request = Mock()
        with self.assertRaises(ValueError):
            self.client.protect(self.request, self.perform)
        self.client._request.assert_not_called()
        self.perform.assert_not_called()


if __name__ == "__main__":
    unittest.main()
