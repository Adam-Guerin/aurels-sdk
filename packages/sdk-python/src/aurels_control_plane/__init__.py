"""Dependency-free client for Aurels v1 signed-permit authorization."""

import json
import math
import time
import uuid
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

MAX_BYTES = 64_000
MAX_DEPTH = 64
SAFE_INTEGER = 2**53 - 1


class AurelsError(RuntimeError):
    """The action did not receive an execution grant."""


class AurelsDenied(AurelsError):
    """The action was explicitly blocked or denied by a reviewer."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _snapshot(value, depth=0):
    if depth > MAX_DEPTH:
        raise ValueError("JSON argument nesting exceeds the inspection budget")
    kind = type(value)
    if value is None or kind in (bool, str):
        return value
    if kind is int and -SAFE_INTEGER <= value <= SAFE_INTEGER:
        return value
    if kind is float and math.isfinite(value):
        return value
    if kind is list:
        return [_snapshot(item, depth + 1) for item in value]
    if kind is dict:
        if any(type(key) is not str for key in value):
            raise ValueError("JSON argument field names must be strings")
        return {key: _snapshot(item, depth + 1) for key, item in value.items()}
    raise ValueError("Action arguments must be exact JSON with safe numbers")


class Aurels:
    def __init__(self, api_key, base_url="http://localhost:54900", timeout=10):
        target = urlsplit(base_url)
        if target.scheme not in ("http", "https") or not target.hostname or target.username or target.password or target.query or target.fragment:
            raise ValueError("Use an HTTP(S) Aurels base URL without credentials, query or fragment")
        if not isinstance(api_key, str) or not api_key or not math.isfinite(timeout) or not 0 < timeout <= 60:
            raise ValueError("Provide an API key and a timeout between 0 and 60 seconds")
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        self._opener = build_opener(ProxyHandler({}), NoRedirect())

    def _request(self, path, payload=None):
        encoded = None if payload is None else json.dumps(_snapshot(payload), ensure_ascii=False, separators=(",", ":")).encode()
        if encoded is not None and len(encoded) > MAX_BYTES:
            raise ValueError("Authorization request exceeds the inspection budget")
        req = Request(self._base_url + path, encoded, headers={
            "Content-Type": "application/json", "X-API-Key": self._api_key,
        })
        try:
            with self._opener.open(req, timeout=self._timeout) as response:
                data = response.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise AurelsError("Aurels response exceeds the inspection budget")
            result = json.loads(data)
        except HTTPError as error:
            error.close()
            raise AurelsError(f"Aurels API returned HTTP {error.code}") from None
        except (URLError, TimeoutError, OSError, UnicodeError, ValueError) as error:
            raise AurelsError("Aurels response was unavailable or invalid") from error
        if not isinstance(result, dict):
            raise AurelsError("Aurels response was invalid")
        return result

    def authorize(self, request):
        """Return the workspace's decision. Call protect for guarded dispatch."""
        return self._request("/api/v1/authorize", request)

    def _await_review(self, approval_id, approval_timeout):
        deadline = time.monotonic() + approval_timeout
        while time.monotonic() < deadline:
            result = self._request("/api/v1/approvals/" + quote(approval_id, safe="")).get("approval")
            if not isinstance(result, dict):
                raise AurelsError("Invalid approval record")
            if result.get("status") == "APPROVED" and time.monotonic() < deadline:
                return result.get("execution_permit")
            if result.get("status") == "DENIED":
                raise AurelsDenied("Aurels approval denied")
            if result.get("status") != "PENDING":
                raise AurelsError("Approval is unavailable")
            time.sleep(min(1, max(0, deadline - time.monotonic())))
        raise AurelsError("Aurels approval timed out")

    def protect(self, request, perform, *, approval_timeout=300):
        """Run a trusted callback only after an explicit allow and a confirmed claim."""
        frozen = _snapshot(request)
        frozen.setdefault("request_id", str(uuid.uuid4()))
        if not isinstance(frozen.get("action", {}).get("parameters"), dict):
            raise ValueError("action.parameters must be a JSON object")
        decision = self.authorize(frozen)
        verdict = decision.get("decision")
        if verdict == "BLOCK":
            raise AurelsDenied("Action blocked by Aurels")
        if verdict not in ("ALLOW", "REQUIRE_APPROVAL"):
            raise AurelsError("Invalid authorization result")
        matched = decision.get("matched_policies")
        if not isinstance(matched, list) or not any(isinstance(policy, dict) and policy.get("decision") == "ALLOW" for policy in matched):
            raise AurelsError("Aurels protected execution requires an explicit allow policy")
        permit = decision.get("execution_permit")
        if verdict == "REQUIRE_APPROVAL":
            approval_id = decision.get("approval_id")
            if not isinstance(approval_id, str) or not approval_id or not 0 < approval_timeout <= 900:
                raise AurelsError("Aurels did not return a usable approval")
            permit = self._await_review(approval_id, approval_timeout)
        if not isinstance(permit, dict):
            raise AurelsError("Aurels did not issue an execution permit")
        claim = self._request("/api/v1/permits/verify", {"permit": permit, "request": frozen})
        if claim.get("valid") is not True:
            raise AurelsError("Aurels execution permit claim failed")
        return perform(frozen["action"]["parameters"])
