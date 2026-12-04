// Exact BigInt parity mirror of gno.land/p/g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0/streammath

export const VERDICT = {
  NONE: 0,
  RELEASE_BUILDER: 1,
  REFUND_SPONSOR: 2,
  SPLIT_50_50: 3,
};

export function verdictLabel(code) {
  switch (Number(code)) {
    case VERDICT.RELEASE_BUILDER: return "RELEASE_BUILDER";
    case VERDICT.REFUND_SPONSOR: return "REFUND_SPONSOR";
    case VERDICT.SPLIT_50_50: return "SPLIT_50_50";
    default: return "PENDING";
  }
}

export function computeVested(totalAmount, startTime, cliffTime, endTime, now) {
  const total = BigInt(totalAmount);
  const start = BigInt(startTime);
  const cliff = BigInt(cliffTime) < start ? start : BigInt(cliffTime);
  const end = BigInt(endTime);
  const cur = BigInt(now);

  if (total <= 0n || end <= start) return 0n;
  if (cur < cliff || cur <= start) return 0n;
  if (cur >= end) return total;

  const elapsed = cur - start;
  const duration = end - start;
  const vested = (total * elapsed) / duration;
  return vested > total ? total : vested < 0n ? 0n : vested;
}

export function computeClaimable(totalAmount, alreadyClaimed, startTime, cliffTime, endTime, now) {
  const total = BigInt(totalAmount);
  const claimed = BigInt(alreadyClaimed) < 0n ? 0n : BigInt(alreadyClaimed);
  if (claimed >= total) return 0n;
  const vested = computeVested(total, startTime, cliffTime, endTime, now);
  if (vested <= claimed) return 0n;
  const diff = vested - claimed;
  const rem = total - claimed;
  return diff > rem ? rem : diff;
}

export function computeCancellationSplit(totalAmount, alreadyClaimed, startTime, cliffTime, endTime, now) {
  const total = BigInt(totalAmount);
  const claimed = BigInt(alreadyClaimed) < 0n ? 0n : BigInt(alreadyClaimed);
  if (total <= 0n || claimed >= total) return { toRecipient: 0n, toSponsor: 0n };
  const toRecipient = computeClaimable(total, claimed, startTime, cliffTime, endTime, now);
  const remaining = total - claimed;
  const cappedRec = toRecipient > remaining ? remaining : toRecipient;
  return { toRecipient: cappedRec, toSponsor: remaining - cappedRec };
}

export function computeDisputeSplit(lockedAmount, verdictCode) {
  const locked = BigInt(lockedAmount);
  if (locked <= 0n) return { toBuilder: 0n, toSponsor: 0n };
  switch (Number(verdictCode)) {
    case VERDICT.RELEASE_BUILDER:
      return { toBuilder: locked, toSponsor: 0n };
    case VERDICT.REFUND_SPONSOR:
      return { toBuilder: 0n, toSponsor: locked };
    case VERDICT.SPLIT_50_50: {
      const toBuilder = locked / 2n;
      return { toBuilder, toSponsor: locked - toBuilder };
    }
    default:
      return { toBuilder: 0n, toSponsor: 0n };
  }
}

export function tallyQuorum(votesRelease, votesRefund, votesSplit, quorum = 2) {
  if (votesRelease >= quorum) return { verdict: VERDICT.RELEASE_BUILDER, reached: true };
  if (votesRefund >= quorum) return { verdict: VERDICT.REFUND_SPONSOR, reached: true };
  if (votesSplit >= quorum) return { verdict: VERDICT.SPLIT_50_50, reached: true };
  if (votesRelease + votesRefund + votesSplit >= 3) {
    return { verdict: VERDICT.SPLIT_50_50, reached: true };
  }
  return { verdict: VERDICT.NONE, reached: false };
}

export function formatGNOT(ugnot) {
  let n = BigInt(ugnot);
  const neg = n < 0n;
  if (neg) n = -n;
  const whole = n / 1_000_000n;
  let frac = (n % 1_000_000n).toString().padStart(6, "0");
  while (frac.length > 2 && frac.endsWith("0")) frac = frac.slice(0, -1);
  return `${neg ? "-" : ""}${whole}.${frac} GNOT`;
}

export function renderProgressBar(part, total, width = 16) {
  const p = BigInt(part);
  const t = BigInt(total);
  const bps = t <= 0n || p <= 0n ? 0n : p >= t ? 10000n : (p * 10000n) / t;
  const filled = Math.min(width, Number((bps * BigInt(width)) / 10000n));
  const whole = bps / 100n;
  const frac = (bps % 100n).toString().padStart(2, "0");
  return `[${"█".repeat(filled)}${"░".repeat(width - filled)}] ${whole}.${frac}%`;
}
