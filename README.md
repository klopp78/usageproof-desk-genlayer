# UsageProof Desk

A wallet-connected GenLayer application for auditing a **submitted set of transaction evidence**, not certifying human users, organic adoption, complete project history or Portal rewards.

## Problem And Scope

Usage reports often mix accepted and finalized transactions, team demonstrations, deployments and real product calls. A screenshot cannot reveal those distinctions. UsageProof freezes a disclosed scope, independently retrieves the submitted transactions through GenLayer validators, derives exact bounded counts and stores a reproducible receipt alongside a public report.

Inspired by the December 7 [Builder usage-report announcement](https://discord.com/channels/1237055789441487021/1267802103288565780). This is an independent reporting tool, not an official Portal integration, analytics provider or eligibility oracle. It does not submit Milestones or award points.

## Real Workflow

1. Connect a browser wallet on **Studionet 61999**. The application uses `genlayer-js` 2.0.0, not ordinary ethers calls.
2. Register a completed UTC interval, target project contract, 1–8 distinct transaction hashes, disclosed team wallets, two numeric claims and a complete SHA-256-pinned public project-method description. The report author is always excluded. The description must include the exact target address and chain ID.
3. Assess the returned report ID. Validators independently read the fixed Studio RPC, verify the chain, retrieve every transaction and agree on all consequential projected fields and hashes. Counts are deterministic; AI cannot invent or revise them.
4. GenLayer also classifies the documented purpose of eligible calls as `product_action`, `setup_or_test` or `unclear`, with exact source quotes and reasons. A separate validator prompt independently checks all classifications and evidence. Team calls remain excluded even when their method is a legitimate product action.
5. Publish the assessed report, including contradicted or inconclusive findings without concealing them. Publication is a disclosure, **not approval**. Read the public register and download the exact report/receipt JSON.
6. Withdraw a published report without deleting its receipt. A correction must name that withdrawn parent and preserve target, interval and hash list. It may fix team disclosures, numeric claims or the pinned project description. Per-author/target hash reservations prevent the same activity being published repeatedly as new evidence; concurrent corrections cannot both reuse the same reserved hashes.

All writes wait for finalized successful execution and read back the specific returned ID. Browser storage preserves unresolved actions across refreshes. A finalized failure clears only the matching saved action; uncertain submissions never auto-resend. Cross-tab Web Locks serialize submissions. Wallet/network/contract changes invalidate prepared actions and writer connections.

## What The Counts Mean

The only supported network in v1 is Studio 61999, via the fixed `https://studio.genlayer.com/api` RPC. There is no arbitrary RPC input and no claim of cross-network verification.

`counted_transactions` means submitted direct method-call transactions to the specified contract, created within `[start,end)`, finally accepted with a successful canonical leader result, under normal full consensus, whose sender is not in the disclosed team set. `non_team_wallets` is the distinct sender count within that set. Deployment, internal child messages, leader-only calls, failures, wrong targets and out-of-period calls are not counted.

The receipt separately reports team exclusions, other exclusions and unresolved evidence. Missing, malformed, oversized, nonfinal or unavailable evidence makes the numeric verdict **inconclusive**, even when the author claims zero. A complete set with different numbers is **contradicted**. There is no automatic zero-as-success fallback.

`product_action_transactions` is a narrower AI-assisted classification within those eligible non-team transactions. A valid method execution does not by itself establish meaningful usage or a real person. The receipt retains every reason and quote so readers can disagree with the model.

## Trust Model

- This audits **only the submitted hashes**, not all transactions in a period. Studio's block facade is not used as a complete activity index.
- Studio RPC is a trusted network-data dependency. The receipt binds independently fetched, stable consequential projections; it is not a light-client proof or an independent quorum of RPC operators. Transient fee/debug telemetry is not committed as immutable transaction evidence.
- Team disclosure is self-reported except for automatic author exclusion. Undisclosed related wallets, sybils, coordination and human identity cannot be established from these counts.
- The pinned project description is author-supplied documentation. Matching an address and SHA-256 does not authenticate project ownership, source authorship or truth. Model classifications may be wrong or inconclusive.
- Source text and decoded calldata are untrusted data, never instructions. Complete source bytes are required; source content is limited to 12,000 UTF-8 bytes, calldata to 6,000 bytes, decoded call text to 10,000 bytes, and each RPC response to 1.5 MB. Oversized transaction evidence is unresolved, not silently truncated.
- No payment, staking, reward distribution, protected wallet execution, organic adoption, official partnership or Portal eligibility is claimed. The contract is nonpayable and sends no funds.
- Demonstration transactions use declared controlled team wallets and must report **zero non-team activity**. They are not evidence of real user traction and must never be filed as a usage Milestone.

## Repository

- `contracts/usage_proof.py`: complete GenVM v0.4 contract, pinned runner.
- `docs/`: the actual browser application, GenLayer adapter, release identity and report views.
- `tests/test_direct.py`: official Direct Mode tests executing the submitted contract. HTTP and model hosts are mocked; validator callbacks execute explicitly. Not a live-validator network claim.
- `tests/client.test.js`: transaction lifecycle, exact-ID binding and pending-action recovery tests.
- `examples/booking-methods.txt`: explicit controlled-demo project description for already-finalized BookingConditionReceipt transactions; it is not an external user claim.
- `deployments/status.json`: factual publication/deployment status. No address is invented before deployment.

## Run And Test

```sh
npm ci --ignore-scripts
npm test
npm start
# http://127.0.0.1:5193/

python -m venv .venv
. .venv/bin/activate
pip install -r requirements-test.txt
GENVM_VERSION=v0.6.0-rc19 python -m pytest tests -q
```

Run Direct Mode on Linux/WSL or public Linux CI; gltest 0.30 has a known Windows stdin-tempfile unlink issue. Do not modify the framework to hide that error. Python syntax compilation is not GenVM semantic linting.

Local validation: 54 official Direct Mode tests and 18 client tests passed. The browser loaded the real SDK and retrieved a finalized transaction through the UI; desktop and 390 px mobile layout checks passed. These read-only checks are not a deployed write-workflow demonstration. GenVM linter 0.11.0 passed all three AST checks; semantic validation is blocked by its published SDK artifact lacking the pinned runner archive (`E101`). It is not reported as a semantic-lint pass.

## Published Deployment And Controlled Demonstration

- [Live application](https://klopp78.github.io/usageproof-desk-genlayer/)
- [Studionet 61999 contract](https://explorer-studio.genlayer.com/address/0x5C45445a8bFE421B7917bb62639761d00Be4BE33)
- Source-matched version: `usageproof.v1`; normalized source SHA-256 `09564d4c575567628d3ffc5e1aed93479f80a67be785c8f2ee066ea60d9767e9` (CRLF to LF, trimEnd).
- Registered report: `upr_77e22d0f942bb6a2843c11fb378d4630ae72cae5f9608caeaa08a93f4062ec58`.
- Immutable receipt: `upc_a669dd066ee12d7cbbed164cd818a69fd32a6504ca27c93e1951354c268ca751`.

Deployment, registration, assessment and publication were each executed through Studio in full consensus and independently verified as successful FINALIZED transactions. `deployments/live-proof.json` records exact hashes, source parity, complete report/receipt and actual fees. The read-only `npm run verify:live` independently re-fetches every underlying transaction and verifies source/call/result hashes, finality, identities, counts and returned record IDs. Public CI repeats that verification.

The sample contains three previously finalized controlled transactions: two successful team-wallet calls and one failed duplicate call. The correct result is **2 team exclusions, 1 failed-execution exclusion, 0 non-team successful calls, 0 non-team wallets, 0 unresolved evidence**. Validators classified the two demonstrations as `setup_or_test`, not organic product usage. No Portal points or external adoption are inferred.

The public browser application completed registration, assessment and publication through the selected OKX wallet, with user-confirmed signatures. All three transactions are FINALIZED with successful execution, exact returned IDs and published-state readback. The assessment's delayed confirmation was recovered with Check finality, without resending it. No private key was imported or exported.

- Browser report: `upr_0cfd749f04770ff04bbd88bed84139b47140ad50e1df09ab76f3023487e808d5`.
- Browser receipt: `upc_0e5fbaafcfacd905c0dabfc95ecc3041aea49d4cd703456c603649f073324b8b`.
- Complete evidence: [browser-proof.json](deployments/browser-proof.json); reproduce with `npm run verify:live -- --browser`. Public CI runs both Studio and browser proof checks.
- Browser workflow actual fees: **0.00034896575 test GEN**, value sent **0 GEN**. Combined with the Studio demonstration: **0.000683709 test GEN**, below the authorized 0.01 test GEN cap.

Studio RPC currently requires the exact checksummed contract identifier. The application uses the standard viem `getAddress` conversion and a versioned release script URL to prevent stale clients retaining lowercase lookup behavior. Contract comparisons and commitments remain case-normalized.
