# TavernStream — Native GNOT Streaming Treasury, Milestone Bounty Escrow & 2-of-3 Arbiter Realm

> Built for the **Gnome Tavern Hackathon** on **Gno.land (`onyx-1`)** (`gno = "0.9"`).  
> Zero-ABI native `ugnot` linear vesting streams, multi-milestone grant escrows, deterministic 2-of-3 arbiter dispute resolution, and an on-chain `gnoweb` Markdown UI powered by `p/moul/txlink/v0`.

![TavernStream Live Console Overview](demo/01-overview.png)

---

## Why TavernStream on Gno.land?

DAO treasuries, grant committees, and hackathons on Gno.land need programmable, auditable `ugnot` disbursement primitives that feel native to Gno rather than ported from Solidity:

1. **Pure / Stateful Separation (`p/` + `r/`)**: All overflow-safe vesting math, conservation-preserving cancellation splits, dispute quorum tallies, and ASCII progress bar rendering live in a stateless reusable pure package (`gno.land/p/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/streammath`) that any Gno realm can import.
2. **Real Gno 0.9 Security Model (`IsUserCall()` + Solvency Invariant)**: Every coin-accepting entry point enforces `cur.Previous().IsUserCall()` before reading `unsafe.OriginSend()` and verifies `banker.NewReadonlyBanker().GetCoin(cur.Address(), "ugnot") >= totalLockedUgnot + amount`, blocking cross-realm `OriginSend()` spoofing attacks against pooled escrow funds.
3. **Zero-Frontend-Required `Render(path)` App**: The realm ships a full multi-route `gnoweb` interface (`/`, `/streams`, `/stream/<id>`, `/bounties`, `/bounty/<id>`, `/account/<addr>`) with one-click `txlink` call links — paired with an optional zero-dependency Onyx Live Web Console (`web/`) that queries `https://rpc.onyx.testnets.gno.land` directly.

---

## Architecture

```
+-----------------------------------------------------------------------------+
|  gno.land/p/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/streammath (Pure Pkg)  |
|  - ComputeVested()           Overflow-safe 64-bit Russian-peasant mulDiv    |
|  - ComputeClaimable()        Monotonic [0, remaining] vested delta          |
|  - ComputeCancellationSplit() Conservation: claimed + toRec + toSpon == tot |
|  - ComputeDisputeSplit()     Exact Release / Refund / 50-50 (odd->sponsor)  |
|  - TallyQuorum()             M-of-N arbiter quorum + deterministic split    |
|  - RenderProgressBar() / FormatGNOT()                                       |
+--------------------------------------+--------------------------------------+
                                       | imports
                                       v
+-----------------------------------------------------------------------------+
|  gno.land/r/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/tavernstream (Realm)      |
|  - Streams:  CreateStream, ClaimStream, CancelStream, PreviewClaimable      |
|  - Bounties: CreateBounty, SubmitMilestone, ApproveMilestone,               |
|              OpenDispute, VoteDispute (2-of-3 + 1-1-1 50/50 fallback),      |
|              ReclaimExpiredBounty                                           |
|  - Security: cur.Previous().IsUserCall() + banker solvency + CEI ordering   |
|  - UI:       Render(path) using p/nt/avl/v0, p/nt/seqid/v0, p/moul/txlink   |
+--------------------------------------+--------------------------------------+
                                       | live ABCI / RPC + gnokey CLI
                                       v
+-----------------------------------------------------------------------------+
|  web/ — Zero-Dependency Onyx Testnet Live Console (Node.js ESM)             |
|  - Live rpc.onyx.testnets.gno.land/status & ABCI vm/qrender + bank/balances |
|  - Interactive SVG vesting curve, milestone workbench, gnoweb MD preview    |
|  - Copy-ready `gnokey maketx call` command builder for every action         |
+-----------------------------------------------------------------------------+
```

---

## Security & Accounting Invariants

| Invariant | Enforcement Mechanism | Tested In |
|---|---|---|
| **Anti-`OriginSend()` Spoofing** | `if !cur.Previous().IsUserCall() { panic(...) }` on all crossing entry points | `TestSecurityIsUserCallAndAuthGuards` |
| **Realm Solvency Check** | `banker.NewReadonlyBanker().GetCoin(cur.Address(), "ugnot") >= totalLockedUgnot + amount` | `requireOriginUgnot` (`types.gno`) |
| **64-Bit Overflow Immunity** | Quotient + remainder decomposition with binary modular `mulDivOverflowSafe` (verified at `10^15 ugnot` over 10-year durations) | `TestComputeVestedLargeNoOverflow` |
| **Strict Fund Conservation** | `alreadyClaimed + toRecipient + toSponsor == totalAmount` & `toBuilder + toSponsor == milestone.Amount` | `TestCancellationConservationInvariant`, `TestStreamCancelConservationAndIrrevocableGuard` |
| **Anti-Deadlock Arbitration** | 2-of-3 quorum settles immediately; a 1-1-1 split deterministically resolves `SPLIT_50_50` so funds can never be permanently trapped | `TestDisputeDeadlock111FallbackAndRenderRoutes` |
| **Double-Vote & Auth Guards** | Per-arbiter vote slots, irrevocable stream lock, sponsor/builder/arbiter role checks, deadline protection for submitted milestones | `TestBountyMilestoneApprovalAndDisputeQuorum`, `TestSecurityIsUserCallAndAuthGuards` |

---

## Verified Test Results & Real GnoVM Gas Benchmarks

All **15/15 automated tests** pass (`gno lint` = 0 errors across all Gno packages):

### 1. Pure Package — `gno.land/p/.../streammath` (`gno test -v`: 5/5 PASS)
| Test | Status | GnoVM Gas |
|---|---|---|
| `TestComputeVestedLinearAndCliff` | PASS | `408,093` |
| `TestComputeVestedLargeNoOverflow` | PASS | `598,314` |
| `TestCancellationConservationInvariant` | PASS | `683,345` |
| `TestDisputeQuorumAndSplits` | PASS | `387,906` |
| `TestRenderProgressBarAndFormatGNOT` | PASS | `860,429` |

### 2. Stateful Realm — `gno.land/r/.../tavernstream` (`gno test -v`: 5/5 PASS)
| Test | Status | GnoVM Gas |
|---|---|---|
| `TestStreamFullLifecycleWithCliff` | PASS | `5,204,320` |
| `TestStreamCancelConservationAndIrrevocableGuard` | PASS | `5,488,691` |
| `TestBountyMilestoneApprovalAndDisputeQuorum` | PASS | `12,482,056` |
| `TestDisputeDeadlock111FallbackAndRenderRoutes` | PASS | `33,957,711` |
| `TestSecurityIsUserCallAndAuthGuards` | PASS | `6,809,492` |

### 3. Companion Onyx Console — `web/` (`npm test`: 5/5 PASS)
- BigInt math parity vs GnoVM `p/streammath` across cliff, midpoint, and `10^15 ugnot` ranges
- Cancellation & dispute conservation invariants
- Local state engine 2-of-3 dispute quorum settlement
- Live `https://rpc.onyx.testnets.gno.land/status` RPC connectivity (`onyx-1`) & `gnokey` command builder
- HTTP REST API (`/api/health`, `/api/state`, stream/bounty actions) & path-traversal protection

---

## Screenshots & Demo Video

- **720p H.264 Demo Video:** [`demo/tavernstream-demo.mp4`](demo/tavernstream-demo.mp4)
- **Live Console Overview & Vesting Curve:** [`demo/01-overview.png`](demo/01-overview.png)
- **Milestone Bounties & 2-of-3 Arbiter Workbench:** [`demo/02-bounties.png`](demo/02-bounties.png)
- **Native On-Chain `Render()` Markdown Preview & Onyx RPC Telemetry:** [`demo/03-render-onyx.png`](demo/03-render-onyx.png)

---

## Quick Start

### Run All Tests (GnoVM + Node.js)
```powershell
# Run full Gno lint + GnoVM tests (requires gno binary built from github.com/gnolang/gno) + npm test
.\scripts\test-gno.ps1

# Or run the zero-dependency companion console tests alone
npm test
```

### Launch the Onyx Live Console
```bash
npm start
# Open http://127.0.0.1:4321
```

### Live Deployment on Gno.land Onyx Testnet (`onyx-1`)

- **Live `gnoweb` Realm App (`HTTP 200`):** [https://onyx.testnets.gno.land/r/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/tavernstream](https://onyx.testnets.gno.land/r/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/tavernstream)
- **Live Pure Package (`gnoweb`):** [https://onyx.testnets.gno.land/p/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/streammath](https://onyx.testnets.gno.land/p/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/streammath)
- **Realm Escrow Address (`11 GNOT` live locked):** `g1syqcqhxfu8javqpsvxrdp832dql4za0hr8nsut`
- **Verified On-Chain Transactions (`onyx-1`):**
  1. `p/streammath` Publish (`Height 1631590`): `gIpc6z9lsK1vmXsfKpJOT8PtigTN4hkTlHM+N6K20/0=`
  2. `r/tavernstream` Publish (`Height 1631592`): `+nivbK4dksKqKt0lkfuzi98p7qAi5DiAdAuryCvmtgg=`
  3. `CreateStream` #1 (`5,000,000 ugnot`, `Height 1631612`): `/x5Q/3RdpkX6tn8V+8TM73BbXb9t11LOSVKyYK3LWek=`
  4. `CreateBounty` #1 (`6,000,000 ugnot` across 3 milestones, `Height 1631614`): `0YuLb1iV6EhNGbYa4i41ekl9lahuUGCFWFzHrs1KeYY=`

### Re-Deploy or Reproduce on `onyx-1`
1. Fund deployer address `g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0` via [https://faucet.gno.land](https://faucet.gno.land).
2. Run the deployment script (publishes `p/streammath` first, then `r/tavernstream`):
```powershell
.\scripts\deploy-onyx.ps1
```
3. Browse the live on-chain realm UI at:
   `https://onyx.testnets.gno.land/r/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/tavernstream`

---

## Repository Layout

```
tavernstream/
├── gno/
│   ├── p/streammath/         # Pure Gno 0.9 library + GnoVM unit tests
│   └── r/tavernstream/          # Stateful Gno 0.9 realm (streams, bounties, disputes, Render) + GnoVM tests
├── web/
│   ├── src/                  # Zero-dep ESM Onyx RPC client, BigInt streamMath mirror, state engine
│   ├── public/index.html     # Dark obsidian Onyx console UI (SVG vesting chart + txlink + gnokey builder)
│   ├── server.mjs            # HTTP + REST API server
│   └── test/tavernstream.test.mjs
├── scripts/
│   ├── test-gno.ps1          # Reproducible Gno lint + GnoVM test + npm test runner
│   └── deploy-onyx.ps1       # 1-command onyx-1 deployment script
└── demo/                     # Real Chrome screenshots + 720p H.264 demo video
```

## License

MIT — Built by [`tranviet28`](https://github.com/tranviet28) for the Gnome Tavern Hackathon.
