import { createClient, abi } from "https://esm.sh/genlayer-js@2.0.0?bundle";
import { studionet } from "https://esm.sh/genlayer-js@2.0.0/chains?bundle";
import { TransactionHashVariant } from "https://esm.sh/genlayer-js@2.0.0/types?bundle";
import { createIcons, icons } from "https://esm.sh/lucide@0.468.0";
import { getAddress } from "https://esm.sh/viem@2.58.8?bundle";
import {
  VERSION,
  CHAIN,
  KEY,
  canonical,
  sha,
  address as validAddress,
  hashes,
  identity,
  outcome,
  assertNoPending,
  recover,
  verifyReport,
  verifyReceipt,
} from "./core.js";
const $ = (id) => document.getElementById(id),
  reader = createClient({ chain: studionet }),
  providers = new Map();
let deployment,
  address,
  account,
  writer,
  activeProvider,
  prepared,
  busy = false,
  offset = 0,
  current,
  currentReceipt;
const normalize = (s) => s.replace(/\r\n/g, "\n").trimEnd();
function status(s) {
  $("status").textContent = s;
}
function badge(s) {
  const b = document.createElement("span");
  b.className = "badge " + s;
  b.textContent = s;
  return b;
}
function text(tag, s, cls) {
  const e = document.createElement(tag);
  e.textContent = s;
  if (cls) e.className = cls;
  return e;
}
function link(label, url) {
  const a = text("a", label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noreferrer";
  return a;
}
function show(id) {
  document.querySelectorAll(".view").forEach((e) => (e.hidden = e.id !== id));
  document
    .querySelectorAll("[data-view]")
    .forEach((e) =>
      e.setAttribute("aria-pressed", String(e.dataset.view === id)),
    );
}
async function guarded(fn) {
  if (busy) return;
  busy = true;
  $("tx-state").textContent = "Working";
  document.querySelectorAll("button").forEach((e) => (e.disabled = true));
  try {
    await fn();
  } catch (e) {
    status(e.shortMessage || e.message || String(e));
  } finally {
    busy = false;
    $("tx-state").textContent = localStorage.getItem(KEY)
      ? "Pending action"
      : prepared
        ? "Prepared"
        : "Idle";
    document.querySelectorAll("button").forEach((e) => (e.disabled = false));
    updateActions();
  }
}
function updateActions() {
  const own = !!current && account?.toLowerCase() === current.config.owner;
  for (const [id, state] of [
    ["assess", "registered"],
    ["publish", "assessed"],
    ["withdraw", "published"],
  ])
    $(id).disabled = busy || !own || current?.state !== state;
}
function invalidate() {
  writer = null;
  account = null;
  prepared = null;
  $("prepared").hidden = true;
  $("connect").textContent = "Connect wallet";
  updateActions();
  status("Wallet or network changed. Reconnect before a write.");
}
function invalidateContract() {
  invalidate();
  address = null;
  current = null;
  currentReceipt = null;
  $("identity").textContent = "Not verified";
}
window.addEventListener("eip6963:announceProvider", (event) => {
  const { info, provider } = event.detail;
  if (providers.has(info.uuid)) return;
  providers.set(info.uuid, provider);
  const o = document.createElement("option");
  o.value = info.uuid;
  o.textContent = info.name;
  $("wallet").append(o);
});
window.dispatchEvent(new Event("eip6963:requestProvider"));
async function read(method, args = []) {
  if (!address) throw Error("Load the audit contract.");
  return reader.readContract({
    address,
    functionName: method,
    args,
    transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
  });
}
async function contractIdentity() {
  if ((await read("get_version")) !== VERSION)
    throw Error("Contract version mismatch.");
  if (
    !deployment.source_sha256 ||
    (await sha(normalize(await reader.getContractCode(address)))) !==
      deployment.source_sha256
  )
    throw Error("Deployed source does not match this release.");
}
async function load() {
  address = getAddress(validAddress($("contract").value.trim()));
  $("identity").textContent = "Checking " + address;
  writer = null;
  account = null;
  prepared = null;
  $("prepared").hidden = true;
  try {
    await contractIdentity();
  } catch (e) {
    address = null;
    throw e;
  }
  $("identity").textContent = "Source verified · " + VERSION;
  status("Deployed source verified.");
  await refresh();
}
async function walletIdentity() {
  const p = providers.get($("wallet").value);
  if (!writer || !p || !account) throw Error("Connect the selected wallet.");
  if (Number(BigInt(await p.request({ method: "eth_chainId" }))) !== CHAIN)
    throw Error("Select Studionet 61999.");
  if (
    (await p.request({ method: "eth_accounts" }))[0]?.toLowerCase() !==
    account.toLowerCase()
  )
    throw Error("Selected wallet account changed.");
  await contractIdentity();
}
async function connect() {
  if (!address) await load();
  const p = providers.get($("wallet").value);
  if (!p) throw Error("Select a wallet provider.");
  if (activeProvider) {
    activeProvider.removeListener?.("accountsChanged", invalidate);
    activeProvider.removeListener?.("chainChanged", invalidate);
  }
  account = (await p.request({ method: "eth_requestAccounts" }))[0];
  if (!account) throw Error("No account selected.");
  writer = createClient({ chain: studionet, provider: p, account });
  try {
    await walletIdentity();
  } catch (e) {
    writer = null;
    account = null;
    throw e;
  }
  activeProvider = p;
  p.on?.("accountsChanged", invalidate);
  p.on?.("chainChanged", invalidate);
  $("connect").textContent = account.slice(0, 6) + "…" + account.slice(-4);
  status("Wallet connected · test GEN only.");
  updateActions();
}
async function network() {
  const p = providers.get($("wallet").value);
  if (!p) throw Error("Select a wallet provider.");
  try {
    await p.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0xf22f" }],
    });
  } catch (e) {
    if (Number(e.code) !== 4902 && Number(e.data?.originalError?.code) !== 4902)
      throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: "0xf22f",
          chainName: "GenLayer Studionet",
          nativeCurrency: { name: "Test GEN", symbol: "GEN", decimals: 18 },
          rpcUrls: ["https://studio.genlayer.com/api"],
          blockExplorerUrls: ["https://explorer-studio.genlayer.com"],
        },
      ],
    });
  }
  invalidate();
  status("Connect the selected wallet on Studionet 61999.");
}
function txLink(hash) {
  $("tx-hash").value = hash;
  $("tx-link").href = "https://explorer-studio.genlayer.com/tx/" + hash;
  $("tx-link").hidden = false;
}
function verifyCall(tx, action) {
  identity(tx, action);
  const call = abi.calldata.decode(Uint8Array.from(tx.data.calldata.raw));
  if (
    call.get("") !== action.method ||
    canonical(call.get("args")) !== canonical(action.args)
  )
    throw Error("Transaction calldata does not match the saved action.");
}
async function finish(action) {
  await walletIdentity();
  if (
    action.account.toLowerCase() !== account.toLowerCase() ||
    action.address.toLowerCase() !== address.toLowerCase()
  )
    throw Error("Reconnect the original account and contract.");
  status("Awaiting successful finalized execution. Do not resend.");
  const result = await recover({
    storage: localStorage,
    reader,
    action,
    verify: async (bytes, a, tx) => {
      verifyCall(tx, a);
      const id = abi.calldata.decode(bytes);
      if (typeof id !== "string") throw Error("Invalid returned record ID.");
      if (a.method === "assess_report") {
        const report = JSON.parse(await read("get_report", [a.args[0]]));
        await verifyReport(report, a.args[0], { ...a, method: "view" });
        await verifyReceipt(
          JSON.parse(await read("get_receipt", [id])),
          id,
          report,
          a,
        );
        return { reportId: a.args[0] };
      }
      await verifyReport(JSON.parse(await read("get_report", [id])), id, a);
      return { reportId: id };
    },
  });
  if (result.failed) {
    status(
      "Finalized failure: " +
        result.reason +
        ". Saved action cleared; nothing resent.",
    );
    return;
  }
  status("Finalized execution and exact report readback verified.");
  await openReport(result.reportId);
  await refresh();
}
async function prepare(method, args) {
  assertNoPending(localStorage);
  await walletIdentity();
  const e = await writer.estimateTransactionFeesForWrite({
    address,
    functionName: method,
    args,
    value: 0n,
  });
  if (BigInt(e.feeValue) > 10000000000000000n)
    throw Error(
      "Fee estimate exceeds the 0.01 test GEN per-action safety cap.",
    );
  prepared = {
    address,
    account,
    method,
    args,
    fees: { distribution: e.distribution, feeValue: e.feeValue },
  };
  $("fee-detail").replaceChildren();
  for (const [k, v] of Object.entries({
    Method: method,
    Account: account,
    Contract: address,
    Network: "Studionet 61999",
    Value: "0 GEN",
    Fee: `${Number(e.feeValue) / 1e18} test GEN`,
  }))
    $("fee-detail").append(text("dt", k), text("dd", v));
  $("prepared").hidden = false;
  status("Prepared. No transaction has been sent.");
  $("prepared").scrollIntoView({ behavior: "smooth", block: "center" });
}
async function send() {
  if (!prepared) throw Error("Prepare an action first.");
  const p = prepared;
  await walletIdentity();
  if (p.account !== account || p.address !== address)
    throw Error("Prepared identity changed.");
  if (!navigator.locks)
    throw Error("This browser lacks the cross-tab write lock.");
  await navigator.locks.request(
    "usageproof-write",
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw Error("Another tab is sending.");
      assertNoPending(localStorage);
      const action = {
        address,
        account,
        method: p.method,
        args: p.args,
        hash: null,
        stage: "signing",
        token: crypto.randomUUID(),
      };
      const original = JSON.stringify(action);
      localStorage.setItem(KEY, original);
      prepared = null;
      $("prepared").hidden = true;
      let hash;
      try {
        hash = await writer.writeContract({
          address,
          functionName: p.method,
          args: p.args,
          value: 0n,
          fees: p.fees,
        });
      } catch (e) {
        if (Number(e.code) === 4001 || Number(e.cause?.code) === 4001) {
          if (localStorage.getItem(KEY) === original)
            localStorage.removeItem(KEY);
        } else
          status(
            "Submission uncertain. Check wallet history and attach its hash; do not resend.",
          );
        throw e;
      }
      if (localStorage.getItem(KEY) !== original)
        throw Error("Saved action changed while signing.");
      action.hash = hash;
      action.stage = "submitted";
      localStorage.setItem(KEY, JSON.stringify(action));
      txLink(hash);
      await finish(action);
    },
  );
}
async function recoverForm() {
  let action = JSON.parse(localStorage.getItem(KEY) || "null");
  if (!action) throw Error("No saved pending action.");
  await walletIdentity();
  const hash = $("tx-hash").value.trim();
  if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw Error("Invalid transaction hash.");
  if (action.hash && action.hash.toLowerCase() !== hash.toLowerCase())
    throw Error("Use the saved transaction hash.");
  if (!action.hash) {
    const candidate = { ...action, hash };
    const tx = await reader.getTransaction({ hash });
    verifyCall(tx, candidate);
    if (localStorage.getItem(KEY) !== JSON.stringify(action))
      throw Error("Saved action changed.");
    action = candidate;
    localStorage.setItem(KEY, JSON.stringify(action));
  }
  await finish(action);
}
async function refresh(more = false) {
  if (!more) {
    offset = 0;
    $("reports").replaceChildren();
  }
  const ids = JSON.parse(await read("list_reports", [BigInt(offset), 10n]));
  for (const id of ids) {
    const r = JSON.parse(await read("get_report", [id]));
    await verifyReport(r, id, { address, method: "view", args: [id] });
    const tr = document.createElement("tr");
    const a = document.createElement("td");
    a.append(
      text("strong", r.config.title),
      text("div", r.config.target, "id"),
    );
    const period = text(
      "td",
      new Date(r.config.start * 1000).toISOString().slice(0, 10) +
        " → " +
        new Date(r.config.end * 1000).toISOString().slice(0, 10),
    );
    const state = document.createElement("td");
    state.append(badge(r.state));
    const number = text("td", String(r.config.hashes.length) + " tx");
    const command = document.createElement("td"),
      b = text("button", "Open");
    b.onclick = () => guarded(() => openReport(id));
    command.append(b);
    tr.append(a, period, state, number, command);
    $("reports").append(tr);
  }
  offset += ids.length;
  $("more").hidden = ids.length < 10;
  if (!offset) {
    const tr = document.createElement("tr"),
      td = text("td", "No reports published yet", "empty");
    td.colSpan = 5;
    tr.append(td);
    $("reports").append(tr);
  }
}
async function openReport(id) {
  const r = JSON.parse((await read("get_report", [id])) || "null");
  await verifyReport(r, id, { address, method: "view", args: [id] });
  let receipt = null;
  if (r.receipt_id) {
    receipt = JSON.parse(await read("get_receipt", [r.receipt_id]));
    await verifyReceipt(receipt, r.receipt_id, r, { address, args: [id] });
  }
  current = r;
  currentReceipt = receipt;
  $("report-title").textContent = r.config.title;
  $("report-id").textContent = id;
  $("metadata").replaceChildren(
    badge(r.state),
    text(
      "span",
      new Date(r.config.start * 1000).toISOString() +
        " → " +
        new Date(r.config.end * 1000).toISOString(),
    ),
    link(
      "Project contract",
      "https://explorer-studio.genlayer.com/address/" + r.config.target,
    ),
  );
  const result = receipt?.result,
    c = result?.counts;
  $("n-submitted").textContent = r.config.hashes.length;
  $("n-counted").textContent = c?.counted_transactions ?? "—";
  $("n-wallets").textContent = c?.non_team_wallets ?? "—";
  $("n-team").textContent = c?.team_excluded ?? "—";
  $("verdict").textContent = result
    ? result.numeric_verdict + " · " + result.semantic_verdict
    : "Not assessed";
  $("observations").replaceChildren();
  for (const o of result?.observations || []) {
    const tr = document.createElement("tr"),
      a = document.createElement("td");
    a.append(
      link(
        o.hash.slice(0, 12) + "…",
        "https://explorer-studio.genlayer.com/tx/" + o.hash,
      ),
      text("div", o.method || "—"),
    );
    const b = text("td", o.sender || "—", "id"),
      d = text("td", o.category || o.state),
      f = result.findings.find((f) => f.hash === o.hash),
      e = document.createElement("td");
    if (f)
      e.append(
        text("strong", f.role),
        text("p", f.reason),
        text("blockquote", f.quote),
      );
    else e.textContent = "Not counted as eligible product evidence";
    tr.append(a, b, d, e);
    $("observations").append(tr);
  }
  $("record").textContent = JSON.stringify({ report: r, receipt }, null, 2);
  show("detail");
  updateActions();
  history.replaceState(null, "", "?report=" + id);
}
function reportInput() {
  const f = new FormData($("new-report"));
  const start = Date.parse(f.get("start") + "Z") / 1000,
    end = Date.parse(f.get("end") + "Z") / 1000;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start >= end ||
    end > Date.now() / 1000
  )
    throw Error("Provide a completed UTC interval.");
  const team = String(f.get("team"))
    .split(/\s+/)
    .filter(Boolean)
    .map(validAddress);
  return {
    title: String(f.get("title")),
    target: validAddress(String(f.get("target")).trim()),
    start,
    end,
    team,
    hashes: hashes(String(f.get("hashes"))),
    claim: {
      counted_transactions: Number(f.get("counted")),
      non_team_wallets: Number(f.get("wallets")),
    },
    source_url: String(f.get("source")).trim(),
    source_sha256: String(f.get("pin")).trim(),
    supersedes: String(f.get("supersedes")).trim(),
    nonce: crypto.randomUUID(),
  };
}
async function preview() {
  const hs = hashes($("new-report").elements.hashes.value);
  const table = document.createElement("table");
  const head = document.createElement("tr");
  ["Transaction", "Sender", "Contract", "Status / execution"].forEach((s) =>
    head.append(text("th", s)),
  );
  table.append(head);
  for (const hash of hs) {
    const t = await reader.getTransaction({ hash }),
      tr = document.createElement("tr");
    [
      hash,
      t.from_address,
      t.to_address,
      t.statusName + " / " + t.txExecutionResultName,
    ].forEach((s) => tr.append(text("td", s || "Unavailable")));
    table.append(tr);
  }
  $("preview-output").replaceChildren(table);
  status("Submitted-set inspection loaded. Not a full-history census.");
}
document
  .querySelectorAll("[data-view]")
  .forEach((b) => (b.onclick = () => show(b.dataset.view)));
$("contract").oninput = invalidateContract;
$("wallet").onchange = invalidate;
$("load").onclick = () => guarded(load);
$("connect").onclick = () => guarded(connect);
$("network").onclick = () => guarded(network);
$("refresh").onclick = () => guarded(() => refresh());
$("more").onclick = () => guarded(() => refresh(true));
$("preview").onclick = () => guarded(preview);
$("send").onclick = () => guarded(send);
$("discard").onclick = () => {
  prepared = null;
  $("prepared").hidden = true;
  status("Preparation discarded. Nothing sent.");
};
$("new-report").onsubmit = (e) => {
  e.preventDefault();
  guarded(() => prepare("register_report", [canonical(reportInput())]));
};
$("recover").onsubmit = (e) => {
  e.preventDefault();
  guarded(recoverForm);
};
for (const [id, method] of [
  ["assess", "assess_report"],
  ["publish", "publish_report"],
  ["withdraw", "withdraw_report"],
])
  $(id).onclick = () => guarded(() => prepare(method, [current.id]));
$("export").onclick = () => {
  if (!current) return;
  const url = URL.createObjectURL(
    new Blob(
      [JSON.stringify({ report: current, receipt: currentReceipt }, null, 2)],
      { type: "application/json" },
    ),
  );
  const a = link("Download", url);
  a.download = current.id + ".json";
  a.click();
  URL.revokeObjectURL(url);
};
const hashButton = document.createElement("button");
hashButton.type = "button";
hashButton.title = "Compute complete source SHA-256";
hashButton.style.alignSelf = "flex-start";
const hashIcon = document.createElement("i");
hashIcon.dataset.lucide = "hash";
hashButton.append(hashIcon, text("span", "Fetch source hash"));
$("new-report").elements.pin.closest("label").append(hashButton);
hashButton.onclick = () =>
  guarded(async () => {
    const u = new URL($("new-report").elements.source.value);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      u.search ||
      u.hash
    )
      throw Error("Use a plain public HTTPS source URL.");
    const r = await fetch(u.href, { cache: "no-store" });
    if (!r.ok) throw Error("Source HTTP " + r.status);
    const b = await r.arrayBuffer();
    if (!b.byteLength || b.byteLength > 12000)
      throw Error("Source must be 1–12000 UTF-8 bytes.");
    new TextDecoder("utf-8", { fatal: true }).decode(b);
    $("new-report").elements.pin.value = [
      ...new Uint8Array(await crypto.subtle.digest("SHA-256", b)),
    ]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
    status(
      "Complete source SHA-256 computed; source is not authenticated by this hash.",
    );
  });
const sampleButton = document.createElement("button");
sampleButton.type = "button";
sampleButton.textContent = "Load team sample";
sampleButton.onclick = () => {
  if (!deployment?.demo) {
    status("Sample not configured.");
    return;
  }
  const d = deployment.demo,
    f = $("new-report").elements;
  for (const k of ["title", "target", "start", "end", "source", "pin"])
    f[k].value = d[k];
  f.team.value = d.team.join("\n");
  f.hashes.value = d.hashes.join("\n");
  f.counted.value = "0";
  f.wallets.value = "0";
  f.supersedes.value = "";
  show("compose");
  status(
    "Controlled team sample. Expected non-team activity: zero. Not a usage Milestone.",
  );
};
$("new-report").querySelector(".section-head").append(sampleButton);
createIcons({ icons });
try {
  deployment = await fetch("deployment.json", { cache: "no-store" }).then((r) =>
    r.json(),
  );
  const pending = JSON.parse(localStorage.getItem(KEY) || "null");
  const initial = pending?.address || deployment.address;
  if (initial) {
    $("contract").value = initial;
    await load();
    const requested = new URL(location.href).searchParams.get("report");
    if (requested) await openReport(requested);
  }
  if (pending) {
    if (pending.hash) txLink(pending.hash);
    status(
      "A saved action needs its original account. Check finality before any new write.",
    );
  }
} catch (e) {
  status(e.message);
}
