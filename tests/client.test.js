import test from "node:test";
import assert from "node:assert/strict";
import {
  canonical,
  sha,
  hashes,
  KEY,
  outcome,
  recover,
  verifyReport,
  verifyReceipt,
  assertNoPending,
} from "../docs/core.js";
const account = "0x" + "1".repeat(40),
  address = "0x" + "2".repeat(40),
  hash = "0x" + "a".repeat(64);
const action = {
  hash,
  account,
  address,
  method: "publish_report",
  args: ["upr_a"],
};
function tx() {
  return {
    hash,
    from_address: account,
    to_address: address,
    statusName: "FINALIZED",
    lifecycle: { state: "finalized", outcome: "accepted" },
    txExecutionResultName: "FINISHED_WITH_RETURN",
    last_leader: account,
    consensus_data: {
      leader_receipt: [
        {
          mode: "leader",
          node_config: { address: account },
          execution_result: "SUCCESS",
          result: { status: "return", payload: { raw: [4] } },
        },
      ],
    },
  };
}
const storage = () => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
};
test("canonical object order, UTF-8 SHA-256", async () => {
  assert.equal(canonical({ b: 1, a: "中" }), '{"a":"\\u4e2d","b":1}');
  assert.equal(
    await sha("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});
test("distinct bounded hash scope", () => {
  assert.deepEqual(hashes(hash), [hash]);
  assert.throws(() => hashes(hash + "\n" + hash));
  assert.throws(() => hashes(""));
  assert.throws(() => hashes("0xabc"));
});
test("successful exact finality returns payload", () =>
  assert.deepEqual([...outcome(tx(), action).bytes], [4]));
for (const [field, value] of [
  ["statusName", "ACCEPTED"],
  ["txExecutionResultName", "FINISHED_WITH_ERROR"],
  ["from_address", address],
  ["to_address", account],
  ["hash", "0x" + "b".repeat(64)],
])
  test("rejects incorrect " + field, () => {
    const t = tx();
    t[field] = value;
    assert.throws(() => outcome(t, action));
  });
test("unknown lifecycle never clears pending", () => {
  const t = tx();
  t.lifecycle.outcome = "unknown";
  assert.throws(() => outcome(t, action));
});
test("finalized error returns terminal failure", () => {
  const t = tx();
  t.txExecutionResultName = "FINISHED_WITH_ERROR";
  t.consensus_data.leader_receipt[0].execution_result = "ERROR";
  t.consensus_data.leader_receipt[0].result = { status: "contract_error" };
  assert.equal(outcome(t, action).failed, true);
});
test("inconsistent error wrapper cannot clear a successful payload", () => {
  const t = tx();
  t.txExecutionResultName = "FINISHED_WITH_ERROR";
  const l = t.consensus_data.leader_receipt[0];
  l.execution_result = "ERROR";
  l.result = btoa(String.fromCharCode(0, 4));
  assert.throws(() => outcome(t, action));
  l.result = { status: "unknown" };
  assert.throws(() => outcome(t, action));
});
test("full success and readback clear only current saved action", async () => {
  const s = storage();
  s.setItem(KEY, JSON.stringify(action));
  assert.throws(() => assertNoPending(s));
  const r = await recover({
    storage: s,
    reader: { waitForTransactionReceipt: async () => tx() },
    action,
    verify: async () => ({ reportId: "upr_a" }),
  });
  assert.equal(r.reportId, "upr_a");
  assert.equal(s.getItem(KEY), null);
});
test("finalized failure releases saved action without retry", async () => {
  const s = storage();
  s.setItem(KEY, JSON.stringify(action));
  const t = tx();
  t.lifecycle.outcome = "validators-timeout";
  const r = await recover({
    storage: s,
    reader: { waitForTransactionReceipt: async () => t },
    action,
    verify: async () => {
      throw Error("must not run");
    },
  });
  assert.equal(r.failed, true);
  assert.equal(s.getItem(KEY), null);
});
test("readback failure preserves pending", async () => {
  const s = storage(),
    saved = JSON.stringify(action);
  s.setItem(KEY, saved);
  await assert.rejects(
    recover({
      storage: s,
      reader: { waitForTransactionReceipt: async () => tx() },
      action,
      verify: async () => {
        throw Error("readback unavailable");
      },
    }),
  );
  assert.equal(s.getItem(KEY), saved);
});
test("unresolved transaction preserves pending", async () => {
  const s = storage(),
    saved = JSON.stringify(action);
  s.setItem(KEY, saved);
  const t = tx();
  t.statusName = "ACCEPTED";
  await assert.rejects(
    recover({
      storage: s,
      reader: { waitForTransactionReceipt: async () => t },
      action,
      verify: async () => ({}),
    }),
  );
  assert.equal(s.getItem(KEY), saved);
});
test("another tab replacement cannot be cleared", async () => {
  const s = storage();
  s.setItem(KEY, JSON.stringify(action));
  await assert.rejects(
    recover({
      storage: s,
      reader: { waitForTransactionReceipt: async () => tx() },
      action,
      verify: async () => {
        s.setItem(KEY, "replacement");
        return {};
      },
    }),
  );
  assert.equal(s.getItem(KEY), "replacement");
});
test("register readback binds the exact nonce/scope under concurrent creates", async () => {
  const input = {
    title: "A",
    target: address,
    team: [],
    hashes: [hash],
    start: 1,
    end: 2,
    claim: { counted_transactions: 0, non_team_wallets: 0 },
    source_url: "https://example.org/a",
    source_sha256: "a".repeat(64),
    supersedes: "",
    nonce: "unique",
  };
  const config = {
    ...input,
    team: [account],
    owner: account,
    contract: address,
    chain_id: 61999,
    schema: "usageproof.v1",
    created_at: 3,
    sequence: 0,
  };
  const id = "upr_" + (await sha(canonical(config)));
  const r = { id, config, state: "registered" };
  await verifyReport(r, id, {
    address,
    account,
    method: "register_report",
    args: [canonical(input)],
  });
  await assert.rejects(
    verifyReport(r, id, {
      address,
      account,
      method: "register_report",
      args: [canonical({ ...input, nonce: "other" })],
    }),
  );
  await assert.rejects(
    verifyReport({ ...r, id: "wrong" }, id, {
      address,
      method: "view",
      args: [id],
    }),
  );
});
test("receipt requires exact report, source, config and returned ID", async () => {
  const report = { config: { a: 1 }, source: "source", receipt_id: "" };
  const config_hash = await sha(canonical(report.config));
  const receipt = {
    report_id: "upr_a",
    config_hash,
    result: { config_hash, project_source_hash: await sha(report.source) },
  };
  const id = "upc_" + (await sha(canonical(receipt)));
  report.receipt_id = id;
  await verifyReceipt(receipt, id, report, { args: ["upr_a"] });
  await assert.rejects(verifyReceipt(receipt, id, report, { args: ["upr_b"] }));
  await assert.rejects(
    verifyReceipt(
      receipt,
      id,
      { ...report, source: "changed" },
      { args: ["upr_a"] },
    ),
  );
});
