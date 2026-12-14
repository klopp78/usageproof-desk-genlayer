"""Official Direct Mode execution; HTTP/model hosts mocked, validators executed explicitly."""
import base64
import copy
import datetime
import hashlib
import json
import types
from pathlib import Path
import pytest
from gltest.direct import VMContext, deploy_contract

ROOT = Path(__file__).resolve().parents[1]
A, B, TARGET = ["0x" + x * 40 for x in "123"]
H = "0x" + "a" * 64
BASE = 1797206400
SOURCE = "Chain 61999. Contract " + TARGET + ". Example product: submit_work delivers a task. configure only changes setup. Demo-only calls are tests, not organic adoption."
URL = "https://project.example/README.txt"


def canon(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"))


def sha(v):
    return hashlib.sha256(v.encode()).hexdigest()


@pytest.fixture
def env(monkeypatch):
    vm = VMContext()
    with vm.activate():
        c = deploy_contract(ROOT / "contracts/usage_proof.py", vm)
        import genlayer as gl
        vm.sender = gl.Address(A)
        vm.warp(datetime.datetime.fromtimestamp(BASE, datetime.timezone.utc).isoformat())
        gl.message.datetime = datetime.datetime.fromtimestamp(BASE, datetime.timezone.utc).isoformat()
        gl.message.chain_id = 61999
        vm.mock_web(URL.replace(".", r"\."), {"status": 200, "body": SOURCE})
        tx = {"hash": H, "from_address": B, "to_address": TARGET, "created_at": datetime.datetime.fromtimestamp(BASE - 60, datetime.timezone.utc).isoformat(),
              "status": "FINALIZED", "txExecutionResultName": "FINISHED_WITH_RETURN", "execution_mode": "NORMAL", "leader_only": False, "type": 2,
              "origin_address": B, "triggered_by": None, "last_leader": A, "consensus_history": {"latestDecision": {"status": "ACCEPTED"}},
              "data": {"calldata": base64.b64encode(gl.calldata.encode({"": "submit_work", "args": ["work-1"]})).decode()},
              "consensus_data": {"leader_receipt": [{"mode": "leader", "node_config": {"address": A}, "execution_result": "SUCCESS", "result": base64.b64encode(b"\0" + gl.calldata.encode("done")).decode()}]}}
        state = {"tx": tx, "chain": "0xf22f", "calls": [], "http": 200}

        def post(url, *, body, headers):
            request = json.loads(body)
            state["calls"].append(request)
            response = state["chain"] if request["method"] == "eth_chainId" else state["tx"]
            return types.SimpleNamespace(status=state["http"], body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": response}).encode())

        monkeypatch.setattr(gl.nondet.web, "post", post)
        vm.mock_llm("USAGE_CLASSIFY", json.dumps(json.dumps({"findings": [{"hash": H, "role": "product_action", "quote": "submit_work delivers a task.", "reason": "The decoded call delivers work through the documented method."}]})))
        vm.mock_llm("USAGE_VALIDATE", json.dumps(json.dumps({"supported": True})))
        yield vm, c, state


def config(**changes):
    v = {"title": "Sample submitted-set audit", "target": TARGET, "start": BASE - 1000, "end": BASE - 1,
         "team": [], "hashes": [H], "claim": {"counted_transactions": 1, "non_team_wallets": 1},
         "source_url": URL, "source_sha256": sha(SOURCE), "supersedes": "", "nonce": "sample"}
    v.update(changes)
    return v


def register(env, **changes):
    return env[1].register_report(canon(config(**changes)))


def assessed(env, **changes):
    rid = register(env, **changes)
    receipt = env[1].assess_report(rid)
    return rid, receipt, json.loads(env[1].get_receipt(receipt))


def test_complete_lifecycle_and_commitments(env):
    vm, c, state = env
    rid = register(env)
    assert vm.run_validator() is True
    receipt = c.assess_report(rid)
    assert vm.run_validator() is True
    assert len([r for r in state["calls"] if r["method"] == "eth_getTransactionByHash"]) == 2
    r = json.loads(c.get_receipt(receipt))
    assert r["result"]["numeric_verdict"] == "supported"
    assert r["result"]["product_action_transactions"] == 1
    assert receipt == "upc_" + sha(canon(r))
    assert c.publish_report(rid) == rid
    assert json.loads(c.get_report(rid))["state"] == "published"
    assert c.withdraw_report(rid) == rid
    assert json.loads(c.get_report(rid))["state"] == "withdrawn"
    assert json.loads(c.get_receipt(receipt)) == r


def test_owner_is_automatically_excluded(env):
    env[2]["tx"]["from_address"] = A
    env[2]["tx"]["origin_address"] = A
    _, _, r = assessed(env, claim={"counted_transactions": 0, "non_team_wallets": 0})
    assert r["result"]["counts"]["team_excluded"] == 1
    assert r["result"]["numeric_verdict"] == "supported"
    assert r["result"]["product_action_transactions"] == 0


def test_explicit_team_and_inflated_claim(env):
    _, _, r = assessed(env, team=[B])
    assert r["result"]["numeric_verdict"] == "contradicted"
    assert r["result"]["counts"]["non_team_wallets"] == 0


@pytest.mark.parametrize("patch,category", [
    ({"to_address": A}, "wrong_contract"),
    ({"created_at": datetime.datetime.fromtimestamp(BASE + 1, datetime.timezone.utc).isoformat()}, "outside_period"),
    ({"leader_only": True}, "not_direct_full_consensus_call"),
    ({"execution_mode": "LEADER_ONLY"}, "not_direct_full_consensus_call"),
    ({"triggered_by": H}, "not_direct_full_consensus_call"),
    ({"type": 1}, "not_direct_full_consensus_call"),
    ({"txExecutionResultName": "FINISHED_WITH_ERROR"}, "failed_execution")])
def test_exclusions(env, patch, category):
    env[2]["tx"].update(patch)
    _, _, r = assessed(env)
    assert r["result"]["observations"][0]["category"] == category
    assert r["result"]["counts"]["counted_transactions"] == 0


@pytest.mark.parametrize("patch", [{"status": "ACCEPTED"}, {"created_at": "bad"}, {"hash": "0x" + "b" * 64}, {"from_address": "bad"}, {"consensus_data": {}}, {"last_leader": B}, {"leader_only": 0}, {"data": {"calldata": "!!!"}}])
def test_unknown_data_is_inconclusive_not_zero_approval(env, patch):
    env[2]["tx"].update(patch)
    _, _, r = assessed(env, claim={"counted_transactions": 0, "non_team_wallets": 0})
    assert r["result"]["numeric_verdict"] == "inconclusive"
    assert r["result"]["counts"]["unresolved"] == 1


def test_http_failure_is_inconclusive(env):
    rid = register(env)
    env[2]["http"] = 503
    with pytest.raises(Exception):
        env[1].assess_report(rid)
    assert json.loads(env[1].get_report(rid))["state"] == "registered"


def test_wrong_chain_rejected(env):
    rid = register(env)
    env[2]["chain"] = "0x1"
    with pytest.raises(Exception, match="rpc_chain_mismatch"):
        env[1].assess_report(rid)


@pytest.mark.parametrize("changes", [
    {"hashes": [H, H]}, {"hashes": []}, {"hashes": ["BAD"]}, {"target": "bad"},
    {"start": BASE}, {"end": BASE + 1}, {"start": True}, {"nonce": ""},
    {"team": ["bad"]}, {"source_sha256": "BAD"},
    {"claim": {"counted_transactions": True, "non_team_wallets": 1}},
    {"claim": {"counted_transactions": 0, "non_team_wallets": 1}},
    {"claim": {"counted_transactions": 2, "non_team_wallets": 1}},
    {"source_url": "https://user@project.example/README.txt"},
    {"source_url": "https://project.example:443/README.txt"},
    {"source_url": "https://project.example%2fevil.example/README.txt"}])
def test_invalid_report(env, changes):
    with pytest.raises(Exception):
        register(env, **changes)


@pytest.mark.parametrize("method", ["assess_report", "publish_report", "withdraw_report"])
def test_owner_authentication(env, method):
    import genlayer as gl
    rid = register(env)
    with env[0].prank(gl.Address(B)), pytest.raises(Exception, match="report_owner_only"):
        getattr(env[1], method)(rid)


def test_replay_and_discovery(env):
    vm, c, _ = env
    rid, receipt, _ = assessed(env)
    with pytest.raises(Exception, match="assessment_closed"):
        c.assess_report(rid)
    c.publish_report(rid)
    duplicate, _, _ = assessed(env, nonce="second")
    assert duplicate != rid
    with pytest.raises(Exception, match="transaction_already_reported"):
        c.publish_report(duplicate)
    assert json.loads(c.list_reports(0, 1)) == [rid]
    assert json.loads(c.list_reports(1, 1)) == [duplicate]
    with pytest.raises(Exception, match="invalid_page"):
        c.list_reports(0, 51)


def test_correction_preserves_original_receipt(env):
    vm, c, _ = env
    rid, receipt, original = assessed(env)
    c.publish_report(rid)
    c.withdraw_report(rid)
    corrected, _, _ = assessed(env, supersedes=rid, nonce="correction", team=[B], claim={"counted_transactions": 0, "non_team_wallets": 0})
    c.publish_report(corrected)
    assert json.loads(c.get_receipt(receipt)) == original
    assert json.loads(c.get_report(corrected))["config"]["supersedes"] == rid
    with pytest.raises(Exception):
        register(env, supersedes=rid, start=BASE - 999)


def test_validator_recomputes_observations_and_counts(env):
    vm, c, state = env
    rid, _, _ = assessed(env)
    state["tx"]["from_address"] = A
    state["tx"]["origin_address"] = A
    assert vm.run_validator() is False


def test_validator_rejects_forged_projection(env):
    vm, _, _ = env
    _, _, r = assessed(env)
    result = copy.deepcopy(r["result"])
    result["counts"]["non_team_wallets"] = 8
    assert vm.run_validator(leader_result=canon(result)) is False


def test_model_disagreement_rejected(env):
    vm, _, _ = env
    assessed(env)
    vm.clear_mocks()
    vm.mock_web(URL.replace(".", r"\."), {"status": 200, "body": SOURCE})
    vm.mock_llm("USAGE_VALIDATE", json.dumps(json.dumps({"supported": False})))
    assert vm.run_validator() is False


def test_malformed_model_fails_closed(env):
    vm, _, _ = env
    vm.clear_mocks()
    vm.mock_web(URL.replace(".", r"\."), {"status": 200, "body": SOURCE})
    vm.mock_llm("USAGE_CLASSIFY", json.dumps("not json"))
    vm.mock_llm("USAGE_VALIDATE", json.dumps(json.dumps({"supported": True})))
    _, _, r = assessed(env)
    assert r["result"]["semantic_verdict"] == "inconclusive"
    assert r["result"]["product_action_transactions"] == 0


@pytest.mark.parametrize("field,value", [("config_hash", "a" * 64), ("project_source_hash", "b" * 64), ("numeric_verdict", "inconclusive"), ("product_action_transactions", 99), ("semantic_verdict", "no_product_actions_supported")])
def test_validator_binds_all_consequential_fields(env, field, value):
    vm, _, _ = env
    _, _, r = assessed(env)
    result = copy.deepcopy(r["result"])
    result[field] = value
    assert vm.run_validator(leader_result=canon(result)) is False


@pytest.mark.parametrize("source", ["Unrelated project with no bound contract", "", "x" * 12001])
def test_missing_oversized_or_unbound_project_source(env, source):
    vm, _, _ = env
    vm.clear_mocks()
    vm.mock_web(URL.replace(".", r"\."), {"status": 200, "body": source})
    with pytest.raises(Exception):
        register(env, source_sha256=sha(source))


def test_changed_source_pin_rejected(env):
    vm, _, _ = env
    vm.clear_mocks()
    vm.mock_web(URL.replace(".", r"\."), {"status": 200, "body": SOURCE + " changed"})
    with pytest.raises(Exception, match="complete_pinned_project_source_required"):
        register(env)
