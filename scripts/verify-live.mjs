// Read-only verification. Never loads a key or sends a transaction.
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createClient, abi } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { TransactionHashVariant } from "genlayer-js/types";
import { canonical } from "../docs/core.js";
const address = "0x5C45445a8bFE421B7917bb62639761d00Be4BE33";
const browserRun = process.argv.includes("--browser");
const reportId = browserRun
  ? "upr_0cfd749f04770ff04bbd88bed84139b47140ad50e1df09ab76f3023487e808d5"
  : "upr_77e22d0f942bb6a2843c11fb378d4630ae72cae5f9608caeaa08a93f4062ec58";
const expected = browserRun ? [
  ["register_report", "0x0ce7c925e5e136609881e5735ffd0118ca230d122f50151a58dd9e21f5844384"],
  ["assess_report", "0x03865b65169a5be38622803f580314d3a2589d61da76a48b55d5f528fabe5304"],
  ["publish_report", "0x5fc154f6c97eca20470132e5d9507192a0b9534411a653cd6be01f9d5cb4637d"],
] : [
  [
    "deploy",
    "0xbd24722c9e88c353dbde7e66e2e2ebd8247da3a4fef34756eab27d296179bcc9",
  ],
  [
    "register_report",
    "0xb6cdad9f69b28a033e5ae6aab2a0af796c13da5282e3aaa1c64517562b7a0f15",
  ],
  [
    "assess_report",
    "0xc12033ae3c5db5b1e1e6a8fef7ee9656dfc4eda6d6b462c3b8d5926fdfa59ffc",
  ],
  [
    "publish_report",
    "0xd2960538b31f119a61c5c481fb0db90a02320450b006a71e06778d6864925fa5",
  ],
];
const client = createClient({ chain: studionet });
const sha = (s) => createHash("sha256").update(s).digest("hex");
const normalize = (s) => s.replace(/\r\n/g, "\n").trimEnd();
const read = async (name, id) =>
  JSON.parse(
    await client.readContract({
      address,
      functionName: name,
      args: [id],
      transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
    }),
  );
const source = normalize(
  await readFile(
    new URL("../contracts/usage_proof.py", import.meta.url),
    "utf8",
  ),
);
assert.equal(normalize(await client.getContractCode(address)), source);
const report = await read("get_report", reportId),
  receipt = await read("get_receipt", report.receipt_id);
assert.equal(report.id, reportId);
assert.equal(reportId, "upr_" + sha(canonical(report.config)));
assert.equal(report.config.contract, address.toLowerCase());
assert.equal(report.config.chain_id, 61999);
assert.equal(report.state, "published");
assert.equal(receipt.report_id, reportId);
assert.equal(report.receipt_id, "upc_" + sha(canonical(receipt)));
assert.equal(receipt.config_hash, sha(canonical(report.config)));
assert.equal(receipt.result.config_hash, receipt.config_hash);
assert.equal(sha(report.source), report.config.source_sha256);
assert.equal(sha(report.source), receipt.result.project_source_hash);
assert.deepEqual(receipt.result.counts, {
  counted_transactions: 0,
  non_team_wallets: 0,
  other_excluded: 1,
  submitted: 3,
  team_excluded: 2,
  unresolved: 0,
});
assert.equal(receipt.result.numeric_verdict, "supported");
assert.equal(receipt.result.semantic_verdict, "no_product_actions_supported");
assert.equal(receipt.result.product_action_transactions, 0);
assert.deepEqual(
  receipt.result.observations.map((o) => o.hash),
  report.config.hashes,
);
for (const observation of receipt.result.observations) {
  const { snapshot_hash, ...data } = observation;
  assert.equal(snapshot_hash, sha(canonical(data)));
  const response = await fetch("https://studio.genlayer.com/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_getTransactionByHash",
      params: [observation.hash],
    }),
  });
  assert.equal(response.status, 200);
  const raw = (await response.json()).result;
  assert.equal(raw.hash, observation.hash);
  assert.equal(raw.status, "FINALIZED");
  assert.equal(raw.from_address.toLowerCase(), observation.sender);
  assert.equal(raw.to_address.toLowerCase(), report.config.target);
  assert.equal(
    Math.floor(Date.parse(raw.created_at) / 1000),
    observation.created_at,
  );
  const bytes = Buffer.from(raw.data.calldata, "base64");
  assert.equal(sha(bytes), observation.calldata_sha256);
  const calldata = abi.calldata.decode(bytes);
  assert.equal(calldata.get(""), observation.method);
  const plain = (v) =>
    v instanceof Map
      ? Object.fromEntries([...v].map(([k, x]) => [k, plain(x)]))
      : Array.isArray(v)
        ? v.map(plain)
        : v;
  assert.equal(
    canonical(plain(calldata)),
    canonical(JSON.parse(observation.call)),
  );
  const leader = raw.consensus_data.leader_receipt.filter(
    (r) =>
      r.mode === "leader" &&
      r.node_config.address.toLowerCase() === raw.last_leader.toLowerCase(),
  );
  assert.equal(leader.length, 1);
  assert.equal(
    sha(Buffer.from(leader[0].result, "base64")),
    observation.result_sha256,
  );
  assert.equal(raw.txExecutionResultName, observation.execution);
  assert.equal(raw.execution_mode, "NORMAL");
  assert.equal(raw.leader_only, false);
  assert.equal(
    raw.consensus_history.latestDecision.status,
    observation.decision,
  );
  if (observation.category === "declared_team") {
    assert.ok(report.config.team.includes(observation.sender));
    assert.equal(raw.txExecutionResultName, "FINISHED_WITH_RETURN");
    assert.equal(leader[0].execution_result, "SUCCESS");
  } else {
    assert.equal(observation.category, "failed_execution");
    assert.equal(raw.txExecutionResultName, "FINISHED_WITH_ERROR");
  }
}
for (const finding of receipt.result.findings) {
  assert.equal(finding.role, "setup_or_test");
  assert.ok(report.source.includes(finding.quote));
  assert.ok(
    receipt.result.observations.some(
      (o) => o.hash === finding.hash && o.category === "declared_team",
    ),
  );
}
const transactions = [];
for (const [method, hash] of expected) {
  const tx = await client.waitForTransactionReceipt({
    hash,
    waitUntil: "finalized",
    fullTransaction: true,
    retries: 5,
    interval: 5000,
  });
  assert.equal(tx.statusName, "FINALIZED");
  assert.equal(tx.lifecycle.state, "finalized");
  assert.equal(tx.lifecycle.outcome, "accepted");
  assert.equal(tx.txExecutionResultName, "FINISHED_WITH_RETURN");
  assert.equal(tx.execution_mode, "NORMAL");
  assert.equal(BigInt(tx.fees.userValue), 0n);
  if (method !== "deploy") {
    assert.equal(tx.to_address.toLowerCase(), address.toLowerCase());
    assert.equal(tx.from_address.toLowerCase(), report.config.owner);
    const call = abi.calldata.decode(Uint8Array.from(tx.data.calldata.raw));
    assert.equal(call.get(""), method);
    if (method === "register_report") {
      const original = JSON.parse(call.get("args")[0]);
      assert.equal(original.nonce, report.config.nonce);
      assert.deepEqual(original.hashes, report.config.hashes);
    } else assert.equal(call.get("args")[0], reportId);
    const leader = tx.consensus_data.leader_receipt.find(
      (r) =>
        r.mode === "leader" &&
        r.node_config.address.toLowerCase() === tx.last_leader.toLowerCase(),
    );
    assert.equal(leader.execution_result, "SUCCESS");
    assert.equal(
      abi.calldata.decode(Uint8Array.from(leader.result.payload.raw)),
      method === "assess_report" ? report.receipt_id : reportId,
    );
  }
  transactions.push({
    method,
    hash,
    status: tx.statusName,
    sender: tx.from_address,
    execution: tx.txExecutionResultName,
    fees: tx.fees,
  });
}
const actualFee = transactions.reduce(
  (n, t) =>
    n +
    BigInt(t.fees.consumed.executionConsumed) +
    BigInt(t.fees.consumed.messageFeesConsumed),
  0n,
);
assert.ok(actualFee < 10000000000000000n);
const proof = {
  checked_at: new Date().toISOString(),
  chain_id: 61999,
  address,
  source_sha256: sha(source),
  source_matched: true,
  source_normalization: "CRLF to LF, trimEnd",
  report,
  receipt,
  transactions,
  actual_test_fee_wei: actualFee.toString(),
  scope:
    "Controlled team demonstration; zero non-team activity. Not organic users, complete history, Portal eligibility or a usage Milestone.",
};
await writeFile(
  new URL(browserRun ? "../deployments/browser-proof.json" : "../deployments/live-proof.json", import.meta.url),
  JSON.stringify(
    proof,
    (_, v) => (typeof v === "bigint" ? v.toString() : v),
    2,
  ) + "\n",
);
console.log(
  "Verified deployed source, exact transactions, all observation hashes, deterministic counts, demo classifications and published final state.",
);
