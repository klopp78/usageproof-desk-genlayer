export const VERSION = "usageproof.v1",
  CHAIN = 61999,
  KEY = "usageproof.pending.v1";
export const canonical = (v) =>
  JSON.stringify(
    (function sort(x) {
      return Array.isArray(x)
        ? x.map(sort)
        : x && typeof x === "object"
          ? Object.fromEntries(
              Object.keys(x)
                .sort()
                .map((k) => [k, sort(x[k])]),
            )
          : x;
    })(v),
  ).replace(
    /[\u007f-\uffff]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );
export async function sha(s) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
export function address(x) {
  if (!/^0x[0-9a-f]{40}$/i.test(x) || /^0x0{40}$/i.test(x))
    throw Error("Invalid contract or wallet address.");
  return x.toLowerCase();
}
export function hashes(text) {
  const a = text.split(/\s+/).filter(Boolean);
  if (
    !a.length ||
    a.length > 8 ||
    a.some((h) => !/^0x[0-9a-f]{64}$/.test(h)) ||
    new Set(a).size !== a.length
  )
    throw Error("Provide 1–8 distinct lowercase transaction hashes.");
  return a;
}
export function leader(tx) {
  let a = (tx.consensus_data?.leader_receipt || []).filter(
    (r) => r.mode === "leader",
  );
  if (tx.last_leader)
    a = a.filter(
      (r) =>
        r.node_config?.address?.toLowerCase() === tx.last_leader.toLowerCase(),
    );
  if (a.length !== 1) throw Error("Canonical execution receipt missing.");
  return a[0];
}
export function identity(tx, action) {
  if (
    (tx.hash || tx.txId)?.toLowerCase() !== action.hash?.toLowerCase() ||
    (tx.from_address || tx.sender)?.toLowerCase() !==
      action.account.toLowerCase() ||
    (tx.to_address || tx.recipient)?.toLowerCase() !==
      action.address.toLowerCase()
  )
    throw Error("Transaction identity mismatch.");
}
export function outcome(tx, action) {
  identity(tx, action);
  if (tx.statusName !== "FINALIZED" || tx.lifecycle?.state !== "finalized")
    throw Error("Execution is not finalized. Keep the pending action.");
  if (
    ["undetermined", "validators-timeout", "leader-timeout"].includes(
      tx.lifecycle.outcome,
    )
  )
    return { failed: true, reason: tx.lifecycle.outcome };
  if (tx.lifecycle.outcome !== "accepted")
    throw Error("Unknown terminal outcome. Keep the pending action.");
  const l = leader(tx);
  if (
    tx.txExecutionResultName === "FINISHED_WITH_ERROR" &&
    l.execution_result === "ERROR"
  ) {
    if (typeof l.result === "string") {
      const b = Uint8Array.from(atob(l.result), (c) => c.charCodeAt(0));
      if (!b.length || b[0] === 0) throw Error("Inconsistent failure payload.");
    } else if (!["contract_error", "vm_error"].includes(l.result?.status))
      throw Error("Unknown failure payload.");
    return { failed: true, reason: "contract-error" };
  }
  if (
    tx.txExecutionResultName !== "FINISHED_WITH_RETURN" ||
    l.execution_result !== "SUCCESS"
  )
    throw Error("Execution result inconsistent.");
  if (l.result?.status === "return")
    return { bytes: Uint8Array.from(l.result.payload.raw) };
  if (typeof l.result !== "string") throw Error("Return payload unavailable.");
  const b = Uint8Array.from(atob(l.result), (c) => c.charCodeAt(0));
  if (b[0] !== 0) throw Error("Non-return execution.");
  return { bytes: b.slice(1) };
}
export function assertNoPending(storage) {
  if (storage.getItem(KEY) !== null)
    throw Error("Resolve the saved action before another write.");
}
export async function recover({ storage, reader, action, verify }) {
  const saved = storage.getItem(KEY);
  if (
    !saved ||
    canonical(JSON.parse(saved)) !== canonical(action) ||
    !action.hash
  )
    throw Error("Saved action changed or transaction hash missing.");
  const tx = await reader.waitForTransactionReceipt({
    hash: action.hash,
    waitUntil: "finalized",
    fullTransaction: true,
    retries: 6,
    interval: 5000,
  });
  const status = outcome(tx, action);
  const result = status.failed
    ? status
    : await verify(status.bytes, action, tx);
  if (storage.getItem(KEY) !== saved)
    throw Error("Another tab changed the saved action.");
  storage.removeItem(KEY);
  return result;
}
export async function verifyReport(r, id, action) {
  if (
    !r ||
    r.id !== id ||
    id !== "upr_" + (await sha(canonical(r.config))) ||
    r.config.schema !== VERSION ||
    r.config.chain_id !== CHAIN ||
    r.config.contract !== action.address.toLowerCase()
  )
    throw Error("Report commitment or deployment mismatch.");
  if (action.method === "register_report") {
    const input = JSON.parse(action.args[0]);
    const c = r.config;
    for (const k of Object.keys(input).filter(
      (k) => !["target", "team"].includes(k),
    ))
      if (canonical(input[k]) !== canonical(c[k]))
        throw Error("Returned report does not match the submitted scope.");
    if (
      c.owner !== action.account.toLowerCase() ||
      c.target !== input.target.toLowerCase() ||
      canonical(c.team) !==
        canonical([...new Set([c.owner, ...input.team.map(address)])].sort())
    )
      throw Error("Report party binding mismatch.");
  } else if (action.args[0] !== id) throw Error("Wrong report returned.");
  if (
    (action.method === "publish_report" && r.state !== "published") ||
    (action.method === "withdraw_report" && r.state !== "withdrawn")
  )
    throw Error("Resulting report state mismatch.");
  return r;
}
export async function verifyReceipt(r, id, report, action) {
  if (
    !r ||
    id !== "upc_" + (await sha(canonical(r))) ||
    r.report_id !== action.args[0] ||
    report.receipt_id !== id ||
    r.config_hash !== (await sha(canonical(report.config))) ||
    r.result.config_hash !== r.config_hash ||
    r.result.project_source_hash !== (await sha(report.source))
  )
    throw Error("Assessment commitment mismatch.");
  return r;
}
