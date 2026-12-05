import {
  VERDICT,
  verdictLabel,
  computeVested,
  computeClaimable,
  computeCancellationSplit,
  computeDisputeSplit,
  tallyQuorum,
  formatGNOT,
  renderProgressBar,
} from "./streamMath.mjs";
import { DEPLOYER_ADDR, buildGnokeyCommand } from "./onyxClient.mjs";

export class TavernStreamEngine {
  constructor(initialUnix = 1796374800) {
    this.now = initialUnix;
    this.nextStreamId = 1;
    this.nextBountyId = 1;
    this.streams = [];
    this.bounties = [];
    this.totalLockedUgnot = 0n;
    this.totalDisbursedUgnot = 0n;
    this.totalRefundedUgnot = 0n;
    this.disputesResolved = 0;
    this.events = [];
    this._seedRealisticDemo();
  }

  _seedRealisticDemo() {
    // Seed 2 realistic Gno.land ecosystem streams + 2 milestone bounties
    const s1 = this.createStream({
      sponsor: DEPLOYER_ADDR,
      recipient: "g1dmt3sa5ucvecxuhf3j6ne5r0e3z4x7h6c03xc0",
      title: "GnoVM Core Contributor Grant — Q4",
      amountUgnot: 25_000_000n,
      cliffSeconds: 86400 * 7,
      durationSeconds: 86400 * 30,
      cancelable: true,
    });
    const s2 = this.createStream({
      sponsor: DEPLOYER_ADDR,
      recipient: "g1akeqsvhucjt8gf5yupyzjxsjd29wv8fayng37c",
      title: "Onyx RPC Indexer Maintainer Retainer",
      amountUgnot: 12_000_000n,
      cliffSeconds: 0,
      durationSeconds: 86400 * 14,
      cancelable: false,
    });

    const b1 = this.createBounty({
      sponsor: DEPLOYER_ADDR,
      builder: "g1dmt3sa5ucvecxuhf3j6ne5r0e3z4x7h6c03xc0",
      arbiters: [
        "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5",
        "g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj",
        "g1manfred47kzduec920z88wfr64ylksmdcedlf5",
      ],
      title: "GRC-20 & AVL Gas Benchmark Suite",
      milestones: [
        { title: "Spec & Deterministic Harness", amountUgnot: 5_000_000n },
        { title: "AVL & Banker Stress Suite", amountUgnot: 8_000_000n },
        { title: "Onyx Mainnet-RC Audit Report", amountUgnot: 7_000_000n },
      ],
      deadlineSeconds: 86400 * 21,
    });

    // Advance 10 days so streams show active vesting + claim partial + milestone progression
    this.advanceTime(86400 * 10);
    this.claimStream(s1.id, s1.recipient);
    this.submitMilestone(b1.id, 0, "https://github.com/tranviet28/gnostream-tavern#spec", b1.builder);
    this.approveMilestone(b1.id, 0, b1.sponsor);
    this.submitMilestone(b1.id, 1, "sha256:9f86d081884c7d659a2feaa0c55ad015", b1.builder);
    this.openDispute(b1.id, 1, "Benchmark variance exceeds 2% threshold on nested AVL updates", b1.sponsor);
    this.voteDispute(b1.id, 1, b1.arbiters[0], VERDICT.SPLIT_50_50);
    void s2;
  }

  advanceTime(seconds) {
    const delta = Math.max(0, Number(seconds));
    this.now += delta;
    return this.now;
  }

  createStream({ sponsor, recipient, title, amountUgnot, cliffSeconds, durationSeconds, cancelable }) {
    const amt = BigInt(amountUgnot);
    if (amt <= 0n) throw new Error("amountUgnot must be > 0");
    if (!recipient || recipient === sponsor) throw new Error("invalid recipient");
    if (durationSeconds <= 0 || cliffSeconds < 0 || cliffSeconds > durationSeconds) {
      throw new Error("invalid cliff/duration schedule");
    }
    const st = {
      id: this.nextStreamId++,
      sponsor: sponsor || DEPLOYER_ADDR,
      recipient,
      title: String(title || "GNOT Stream").trim().slice(0, 120),
      totalAmount: amt,
      claimed: 0n,
      refunded: 0n,
      startTime: this.now,
      cliffTime: this.now + Number(cliffSeconds),
      endTime: this.now + Number(durationSeconds),
      cancelable: Boolean(cancelable),
      status: "ACTIVE",
      createdAt: this.now,
    };
    this.streams.push(st);
    this.totalLockedUgnot += amt;
    this.events.unshift({ type: "StreamCreated", id: st.id, amount: amt.toString(), ts: this.now });
    return st;
  }

  claimStream(streamId, caller) {
    const st = this.streams.find((s) => s.id === Number(streamId));
    if (!st) throw new Error("stream not found");
    if (st.status !== "ACTIVE") throw new Error("stream is not active");
    if (caller && caller !== st.recipient && caller !== st.sponsor) throw new Error("unauthorized");
    const claimable = computeClaimable(st.totalAmount, st.claimed, st.startTime, st.cliffTime, st.endTime, this.now);
    if (claimable <= 0n) throw new Error("nothing claimable yet");
    st.claimed += claimable;
    this.totalLockedUgnot -= claimable;
    this.totalDisbursedUgnot += claimable;
    if (st.claimed === st.totalAmount) st.status = "COMPLETED";
    this.events.unshift({ type: "StreamClaimed", id: st.id, amount: claimable.toString(), ts: this.now });
    return { stream: st, claimed: claimable };
  }

  cancelStream(streamId, caller) {
    const st = this.streams.find((s) => s.id === Number(streamId));
    if (!st) throw new Error("stream not found");
    if (st.status !== "ACTIVE") throw new Error("stream is not active");
    if (!st.cancelable) throw new Error("stream is irrevocable");
    if (caller && caller !== st.sponsor) throw new Error("only sponsor may cancel");
    const { toRecipient, toSponsor } = computeCancellationSplit(
      st.totalAmount, st.claimed, st.startTime, st.cliffTime, st.endTime, this.now
    );
    const remaining = st.totalAmount - st.claimed;
    if (toRecipient + toSponsor !== remaining) throw new Error("conservation invariant failed");
    st.claimed += toRecipient;
    st.refunded = toSponsor;
    st.status = "CANCELLED";
    this.totalLockedUgnot -= remaining;
    this.totalDisbursedUgnot += toRecipient;
    this.totalRefundedUgnot += toSponsor;
    this.events.unshift({ type: "StreamCancelled", id: st.id, toRecipient: toRecipient.toString(), toSponsor: toSponsor.toString(), ts: this.now });
    return { stream: st, toRecipient, toSponsor };
  }

  createBounty({ sponsor, builder, arbiters, title, milestones, deadlineSeconds }) {
    if (!Array.isArray(arbiters) || arbiters.length !== 3 || new Set(arbiters).size !== 3) {
      throw new Error("exactly 3 distinct arbiters required");
    }
    if (!Array.isArray(milestones) || milestones.length === 0 || milestones.length > 10) {
      throw new Error("1..10 milestones required");
    }
    let totalFunded = 0n;
    const msList = milestones.map((m, idx) => {
      const amt = BigInt(m.amountUgnot);
      if (amt <= 0n) throw new Error("milestone amount must be > 0");
      totalFunded += amt;
      return {
        index: idx,
        title: String(m.title || `Milestone ${idx + 1}`).trim(),
        amount: amt,
        status: "PENDING",
        deliverable: "",
        paidToBuilder: 0n,
        refundSponsor: 0n,
        disputeReason: "",
        votes: [0, 0, 0],
        finalVerdict: 0,
      };
    });
    const b = {
      id: this.nextBountyId++,
      sponsor: sponsor || DEPLOYER_ADDR,
      builder,
      arbiters,
      title: String(title || "Milestone Bounty").trim(),
      totalFunded,
      totalReleased: 0n,
      totalRefunded: 0n,
      deadline: this.now + Number(deadlineSeconds),
      createdAt: this.now,
      milestones: msList,
    };
    this.bounties.push(b);
    this.totalLockedUgnot += totalFunded;
    this.events.unshift({ type: "BountyCreated", id: b.id, total: totalFunded.toString(), ts: this.now });
    return b;
  }

  submitMilestone(bountyId, idx, deliverable, caller) {
    const b = this.bounties.find((x) => x.id === Number(bountyId));
    if (!b) throw new Error("bounty not found");
    if (caller && caller !== b.builder) throw new Error("only builder may submit");
    const ms = b.milestones[Number(idx)];
    if (!ms || ms.status !== "PENDING") throw new Error("milestone not pending");
    if (this.now > b.deadline) throw new Error("deadline passed");
    ms.deliverable = String(deliverable || "").trim();
    if (!ms.deliverable) throw new Error("deliverable required");
    ms.status = "SUBMITTED";
    this.events.unshift({ type: "MilestoneSubmitted", bountyId: b.id, milestone: ms.index, ts: this.now });
    return ms;
  }

  approveMilestone(bountyId, idx, caller) {
    const b = this.bounties.find((x) => x.id === Number(bountyId));
    if (!b) throw new Error("bounty not found");
    if (caller && caller !== b.sponsor) throw new Error("only sponsor may approve");
    const ms = b.milestones[Number(idx)];
    if (!ms || (ms.status !== "SUBMITTED" && ms.status !== "PENDING")) throw new Error("invalid milestone status");
    ms.status = "APPROVED";
    ms.paidToBuilder = ms.amount;
    b.totalReleased += ms.amount;
    this.totalLockedUgnot -= ms.amount;
    this.totalDisbursedUgnot += ms.amount;
    this.events.unshift({ type: "MilestoneApproved", bountyId: b.id, milestone: ms.index, amount: ms.amount.toString(), ts: this.now });
    return ms;
  }

  openDispute(bountyId, idx, reason, caller) {
    const b = this.bounties.find((x) => x.id === Number(bountyId));
    if (!b) throw new Error("bounty not found");
    if (caller && caller !== b.sponsor && caller !== b.builder) throw new Error("only sponsor/builder");
    const ms = b.milestones[Number(idx)];
    if (!ms || ms.status !== "SUBMITTED") throw new Error("only submitted milestone can be disputed");
    ms.status = "DISPUTED";
    ms.disputeReason = String(reason || "").trim() || "Scope dispute";
    this.events.unshift({ type: "DisputeOpened", bountyId: b.id, milestone: ms.index, ts: this.now });
    return ms;
  }

  voteDispute(bountyId, idx, arbiter, verdictCode) {
    const b = this.bounties.find((x) => x.id === Number(bountyId));
    if (!b) throw new Error("bounty not found");
    const ms = b.milestones[Number(idx)];
    if (!ms || ms.status !== "DISPUTED") throw new Error("milestone not disputed");
    const arbIdx = b.arbiters.indexOf(arbiter);
    if (arbIdx < 0) throw new Error("not an arbiter");
    if (ms.votes[arbIdx] !== 0) throw new Error("arbiter already voted");
    const code = Number(verdictCode);
    if (![1, 2, 3].includes(code)) throw new Error("invalid verdict code");
    ms.votes[arbIdx] = code;

    const vR = ms.votes.filter((v) => v === 1).length;
    const vF = ms.votes.filter((v) => v === 2).length;
    const vS = ms.votes.filter((v) => v === 3).length;
    const { verdict, reached } = tallyQuorum(vR, vF, vS, 2);
    if (!reached) return { status: "VOTE_RECORDED", milestone: ms };

    const { toBuilder, toSponsor } = computeDisputeSplit(ms.amount, verdict);
    ms.status = "RESOLVED";
    ms.finalVerdict = verdict;
    ms.paidToBuilder = toBuilder;
    ms.refundSponsor = toSponsor;
    b.totalReleased += toBuilder;
    b.totalRefunded += toSponsor;
    this.totalLockedUgnot -= ms.amount;
    this.totalDisbursedUgnot += toBuilder;
    this.totalRefundedUgnot += toSponsor;
    this.disputesResolved++;
    this.events.unshift({
      type: "DisputeResolved",
      bountyId: b.id,
      milestone: ms.index,
      verdict: verdictLabel(verdict),
      toBuilder: toBuilder.toString(),
      toSponsor: toSponsor.toString(),
      ts: this.now,
    });
    return { status: verdictLabel(verdict), toBuilder, toSponsor, milestone: ms };
  }

  renderGnowebMarkdown() {
    const lines = [
      "# TavernStream — Native GNOT Streaming Treasury & Milestone Escrow",
      "",
      "| Metric | Value |",
      "|---|---|",
      `| **Locked TVL** | \`${formatGNOT(this.totalLockedUgnot)}\` (\`${this.totalLockedUgnot} ugnot\`) |`,
      `| **Total Disbursed** | \`${formatGNOT(this.totalDisbursedUgnot)}\` |`,
      `| **Total Refunded** | \`${formatGNOT(this.totalRefundedUgnot)}\` |`,
      `| **Streams / Bounties / Disputes** | \`${this.streams.length}\` / \`${this.bounties.length}\` / \`${this.disputesResolved}\` |`,
      "",
      "## Active Streams",
      "",
      "| ID | Title | Total | Progress | Status |",
      "|---|---|---|---|---|",
      ...this.streams.map((st) => {
        const vested = st.status === "ACTIVE"
          ? computeVested(st.totalAmount, st.startTime, st.cliffTime, st.endTime, this.now)
          : st.claimed;
        return `| #${st.id} | ${st.title} | ${formatGNOT(st.totalAmount)} | \`${renderProgressBar(vested, st.totalAmount, 14)}\` | **${st.status}** |`;
      }),
      "",
      "## Milestone Bounties (2-of-3 Arbiter Escrow)",
      "",
      "| ID | Title | Funded | Released | Milestones |",
      "|---|---|---|---|---|",
      ...this.bounties.map(
        (b) => `| #${b.id} | ${b.title} | ${formatGNOT(b.totalFunded)} | ${formatGNOT(b.totalReleased)} | ${b.milestones.map((m) => `${m.title}:${m.status}`).join(", ")} |`
      ),
    ];
    return lines.join("\n");
  }

  snapshot() {
    return {
      now: this.now,
      stats: {
        lockedUgnot: this.totalLockedUgnot.toString(),
        lockedFormatted: formatGNOT(this.totalLockedUgnot),
        disbursedUgnot: this.totalDisbursedUgnot.toString(),
        disbursedFormatted: formatGNOT(this.totalDisbursedUgnot),
        refundedUgnot: this.totalRefundedUgnot.toString(),
        refundedFormatted: formatGNOT(this.totalRefundedUgnot),
        streamCount: this.streams.length,
        bountyCount: this.bounties.length,
        disputesResolved: this.disputesResolved,
      },
      streams: this.streams.map((st) => {
        const vested = st.status === "ACTIVE"
          ? computeVested(st.totalAmount, st.startTime, st.cliffTime, st.endTime, this.now)
          : st.claimed;
        const claimable = st.status === "ACTIVE"
          ? computeClaimable(st.totalAmount, st.claimed, st.startTime, st.cliffTime, st.endTime, this.now)
          : 0n;
        return {
          ...st,
          totalAmount: st.totalAmount.toString(),
          totalFormatted: formatGNOT(st.totalAmount),
          claimed: st.claimed.toString(),
          claimedFormatted: formatGNOT(st.claimed),
          refunded: st.refunded.toString(),
          vested: vested.toString(),
          vestedFormatted: formatGNOT(vested),
          claimable: claimable.toString(),
          claimableFormatted: formatGNOT(claimable),
          progressBar: renderProgressBar(vested, st.totalAmount, 16),
          pct: st.totalAmount > 0n ? Number((vested * 10000n) / st.totalAmount) / 100 : 0,
          gnokeyClaimCmd: buildGnokeyCommand("ClaimStream", [st.id]),
        };
      }),
      bounties: this.bounties.map((b) => ({
        ...b,
        totalFunded: b.totalFunded.toString(),
        totalFundedFormatted: formatGNOT(b.totalFunded),
        totalReleased: b.totalReleased.toString(),
        totalReleasedFormatted: formatGNOT(b.totalReleased),
        totalRefunded: b.totalRefunded.toString(),
        milestones: b.milestones.map((m) => ({
          ...m,
          amount: m.amount.toString(),
          amountFormatted: formatGNOT(m.amount),
          paidToBuilder: m.paidToBuilder.toString(),
          refundSponsor: m.refundSponsor.toString(),
          finalVerdictLabel: verdictLabel(m.finalVerdict),
          voteLabels: m.votes.map((v) => verdictLabel(v)),
        })),
      })),
      events: this.events.slice(0, 20),
      gnowebMarkdown: this.renderGnowebMarkdown(),
    };
  }
}
