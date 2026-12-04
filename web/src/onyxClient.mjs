// Live Tendermint/BFT2 JSON-RPC & ABCI query client for Gno.land Onyx Testnet (onyx-1)

export const ONYX_RPC_URL = process.env.GNO_RPC_URL || "https://rpc.onyx.testnets.gno.land";
export const ONYX_CHAIN_ID = "onyx-1";
export const DEPLOYER_ADDR = "g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0";
export const PKG_PATH = `gno.land/p/${DEPLOYER_ADDR}/streammath`;
export const REALM_PATH = `gno.land/r/${DEPLOYER_ADDR}/gnostream`;

export async function fetchOnyxStatus(rpcUrl = ONYX_RPC_URL, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${rpcUrl.replace(/\/+$/, "")}/status`, {
      signal: controller.signal,
      headers: { "user-agent": "gnostream-tavern/1.0" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const r = j.result || {};
    return {
      connected: true,
      rpcUrl,
      network: r.node_info?.network || ONYX_CHAIN_ID,
      buildVersion: r.build_version || r.node_info?.version || "unknown",
      latestHeight: Number(r.sync_info?.latest_block_height || 0),
      latestBlockTime: r.sync_info?.latest_block_time || null,
      catchingUp: Boolean(r.sync_info?.catching_up),
    };
  } catch (err) {
    return {
      connected: false,
      rpcUrl,
      network: ONYX_CHAIN_ID,
      error: err.message,
      latestHeight: 0,
      latestBlockTime: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function queryAbciRender(realmPath = REALM_PATH, renderPath = "", rpcUrl = ONYX_RPC_URL, timeoutMs = 6000) {
  const payload = `${realmPath}:${renderPath}`;
  const hexData = "0x" + Buffer.from(payload, "utf8").toString("hex");
  const url = `${rpcUrl.replace(/\/+$/, "")}/abci_query?path=%22vm/qrender%22&data=${hexData}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const resp = j.result?.response;
    if (!resp || resp.Error || !resp.Data) {
      return { deployed: false, error: resp?.Log || resp?.Error?.["@type"] || "not_deployed", markdown: "" };
    }
    const markdown = Buffer.from(resp.Data, "base64").toString("utf8");
    return { deployed: true, markdown, height: Number(resp.Height || 0) };
  } catch (err) {
    return { deployed: false, error: err.message, markdown: "" };
  } finally {
    clearTimeout(timer);
  }
}

export async function queryOnyxBalance(address = DEPLOYER_ADDR, rpcUrl = ONYX_RPC_URL, timeoutMs = 6000) {
  const url = `${rpcUrl.replace(/\/+$/, "")}/abci_query?path=%22bank/balances/${encodeURIComponent(address)}%22`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const data = j.result?.response?.Data;
    const raw = data ? Buffer.from(data, "base64").toString("utf8") : "";
    const m = raw.match(/(\d+)ugnot/);
    return { address, ugnot: m ? Number(m[1]) : 0, raw };
  } catch (err) {
    return { address, ugnot: 0, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

export function buildGnokeyCommand(funcName, args = [], sendUgnot = 0) {
  const argFlags = args.map((a) => `-args "${String(a).replace(/"/g, '\\"')}"`).join(" ");
  const sendFlag = sendUgnot > 0 ? `-send "${sendUgnot}ugnot" ` : "";
  return `gnokey maketx call -pkgpath "${REALM_PATH}" -func "${funcName}" ${argFlags} ${sendFlag}-gas-fee 1000000ugnot -gas-wanted 10000000 -broadcast -chainid "${ONYX_CHAIN_ID}" -remote "${ONYX_RPC_URL}" tranviet28_onyx`.replace(/\s+/g, " ");
}
