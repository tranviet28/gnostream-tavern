import test from "node:test";
import assert from "node:assert/strict";
import {
  VERDICT,
  computeVested,
  computeClaimable,
  computeCancellationSplit,
  computeDisputeSplit,
  tallyQuorum,
  formatGNOT,
  renderProgressBar,
} from "../src/streamMath.mjs";
import { TavernStreamEngine } from "../src/stateEngine.mjs";
import { fetchOnyxStatus, buildGnokeyCommand, REALM_PATH } from "../src/onyxClient.mjs";
import { createServer } from "../server.mjs";

test("streamMath matches GnoVM p/streammath cliff, midpoint, and large-value invariants", () => {
  assert.equal(computeVested(10_000_000n, 1000, 1250, 2000, 1249), 0n);
  assert.equal(computeVested(10_000_000n, 1000, 1250, 2000, 1250), 2_500_000n);
  assert.equal(computeVested(10_000_000n, 1000, 1250, 2000, 1500), 5_000_000n);
  assert.equal(computeVested(10_000_000n, 1000, 1250, 2000, 2500), 10_000_000n);
  // Overflow-safe 10^15 ugnot over 4 years
  assert.equal(computeVested(1_000_000_000_000_000n, 0, 0, 126_144_000, 63_072_000), 500_000_000_000_000n);
  assert.equal(formatGNOT(1_500_000n), "1.50 GNOT");
  assert.equal(renderProgressBar(50n, 100n, 10), "[█████░░░░░] 50.00%");
});

test("streamMath cancellation and dispute conservation invariants hold across all states", () => {
  const total = 7_777_777n;
  for (const now of [50, 199, 200, 333, 600, 1099, 1100, 5000]) {
    const claimed = computeClaimable(total, 0n, 100, 200, 1100, Math.floor(now / 2));
    const { toRecipient, toSponsor } = computeCancellationSplit(total, claimed, 100, 200, 1100, now);
    assert.equal(claimed + toRecipient + toSponsor, total);
  }
  const oddSplit = computeDisputeSplit(101n, VERDICT.SPLIT_50_50);
  assert.equal(oddSplit.toBuilder, 50n);
  assert.equal(oddSplit.toSponsor, 51n);
  assert.deepEqual(tallyQuorum(1, 1, 1, 2), { verdict: VERDICT.SPLIT_50_50, reached: true });
});

test("TavernStreamEngine dispute 2-of-3 quorum settles funds and maintains conservation", () => {
  const eng = new TavernStreamEngine();
  const snapBefore = eng.snapshot();
  const b = snapBefore.bounties[0];
  // Arbiter #2 agrees with Arbiter #1 on Split 50/50 -> settles 8,000,000 ugnot into 4M + 4M
  const res = eng.voteDispute(b.id, 1, b.arbiters[1], VERDICT.SPLIT_50_50);
  assert.equal(res.status, "SPLIT_50_50");
  assert.equal(res.toBuilder, 4_000_000n);
  assert.equal(res.toSponsor, 4_000_000n);
  assert.equal(eng.disputesResolved, 1);
});

test("Onyx RPC client connects to live onyx-1 testnet and generates valid gnokey command", async () => {
  const status = await fetchOnyxStatus();
  assert.equal(status.connected, true);
  assert.equal(status.network, "onyx-1");
  assert.ok(status.latestHeight > 1_000_000);
  const cmd = buildGnokeyCommand("ClaimStream", [1]);
  assert.ok(cmd.includes(REALM_PATH));
  assert.ok(cmd.includes('-func "ClaimStream"'));
});

test("HTTP server serves /api/health, /api/state, stream actions, and blocks path traversal", async () => {
  const srv = createServer();
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const { port } = srv.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const h = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(h.ok, true);
    const st = await fetch(`${base}/api/state`).then((r) => r.json());
    assert.ok(st.state.streams.length >= 2);
    assert.ok(st.state.gnowebMarkdown.includes("TavernStream"));
    const adv = await fetch(`${base}/api/advance`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ seconds: 86400 }),
    }).then((r) => r.json());
    assert.equal(adv.ok, true);
    const trav = await fetch(`${base}/..%2F..%2Fpackage.json`);
    assert.equal(trav.status, 404);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
