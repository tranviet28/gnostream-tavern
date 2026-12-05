import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TavernStreamEngine } from "./src/stateEngine.mjs";
import {
  ONYX_RPC_URL,
  ONYX_CHAIN_ID,
  DEPLOYER_ADDR,
  PKG_PATH,
  REALM_PATH,
  fetchOnyxStatus,
  queryAbciRender,
  queryOnyxBalance,
  buildGnokeyCommand,
} from "./src/onyxClient.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

function json(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let len = 0;
  for await (const c of req) {
    len += c.length;
    if (len > 1_000_000) throw new Error("payload too large");
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

export function createServer({ engine = new TavernStreamEngine(), rpcUrl = ONYX_RPC_URL } = {}) {
  let cachedOnyx = null;
  let cachedOnyxAt = 0;

  async function getOnyxTelemetry(force = false) {
    const now = Date.now();
    if (!force && cachedOnyx && now - cachedOnyxAt < 15_000) return cachedOnyx;
    const [status, balance, render] = await Promise.all([
      fetchOnyxStatus(rpcUrl),
      queryOnyxBalance(DEPLOYER_ADDR, rpcUrl),
      queryAbciRender(REALM_PATH, "", rpcUrl),
    ]);
    cachedOnyx = {
      status,
      balance,
      render,
      chainId: ONYX_CHAIN_ID,
      deployer: DEPLOYER_ADDR,
      pkgPath: PKG_PATH,
      realmPath: REALM_PATH,
      faucetUrl: "https://faucet.gno.land",
    };
    cachedOnyxAt = now;
    return cachedOnyx;
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = url.pathname;

      if (pathname === "/api/health") {
        return json(res, 200, { ok: true, service: "tavernstream", chainId: ONYX_CHAIN_ID });
      }
      if (pathname === "/api/onyx") {
        const telemetry = await getOnyxTelemetry(url.searchParams.get("refresh") === "1");
        return json(res, 200, telemetry);
      }
      if (pathname === "/api/state" && req.method === "GET") {
        const onyx = await getOnyxTelemetry(false);
        return json(res, 200, { onyx, state: engine.snapshot() });
      }
      if (pathname === "/api/advance" && req.method === "POST") {
        const body = await readBody(req);
        engine.advanceTime(Number(body.seconds || 86400));
        return json(res, 200, { ok: true, state: engine.snapshot() });
      }
      if (pathname === "/api/streams" && req.method === "POST") {
        const body = await readBody(req);
        const st = engine.createStream({
          sponsor: body.sponsor || DEPLOYER_ADDR,
          recipient: body.recipient,
          title: body.title,
          amountUgnot: BigInt(body.amountUgnot),
          cliffSeconds: Number(body.cliffSeconds || 0),
          durationSeconds: Number(body.durationSeconds || 86400 * 14),
          cancelable: body.cancelable !== false,
        });
        const cmd = buildGnokeyCommand(
          "CreateStream",
          [st.recipient, st.title, Number(body.cliffSeconds || 0), Number(body.durationSeconds || 86400 * 14), st.cancelable],
          Number(st.totalAmount)
        );
        return json(res, 201, { ok: true, id: st.id, gnokeyCmd: cmd, state: engine.snapshot() });
      }
      if (pathname.startsWith("/api/streams/") && pathname.endsWith("/claim") && req.method === "POST") {
        const id = Number(pathname.split("/")[3]);
        const result = engine.claimStream(id);
        return json(res, 200, { ok: true, claimedUgnot: result.claimed.toString(), state: engine.snapshot() });
      }
      if (pathname.startsWith("/api/streams/") && pathname.endsWith("/cancel") && req.method === "POST") {
        const id = Number(pathname.split("/")[3]);
        const result = engine.cancelStream(id);
        return json(res, 200, {
          ok: true,
          toRecipient: result.toRecipient.toString(),
          toSponsor: result.toSponsor.toString(),
          state: engine.snapshot(),
        });
      }
      if (pathname.startsWith("/api/bounties/") && pathname.endsWith("/vote") && req.method === "POST") {
        const id = Number(pathname.split("/")[3]);
        const body = await readBody(req);
        const result = engine.voteDispute(id, Number(body.milestoneIdx), body.arbiter, Number(body.verdictCode));
        return json(res, 200, { ok: true, result: { status: result.status }, state: engine.snapshot() });
      }
      if (pathname.startsWith("/api/bounties/") && pathname.endsWith("/approve") && req.method === "POST") {
        const id = Number(pathname.split("/")[3]);
        const body = await readBody(req);
        engine.approveMilestone(id, Number(body.milestoneIdx));
        return json(res, 200, { ok: true, state: engine.snapshot() });
      }

      // Serve static assets from web/public safely (no path traversal)
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const safePath = path.resolve(PUBLIC_DIR, rel);
      if (!safePath.startsWith(PUBLIC_DIR) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        return res.end("Not Found");
      }
      const ext = path.extname(safePath);
      const mime = ext === ".html" ? "text/html; charset=utf-8" : ext === ".css" ? "text/css" : "application/javascript";
      res.writeHead(200, { "content-type": mime });
      fs.createReadStream(safePath).pipe(res);
    } catch (err) {
      json(res, 400, { ok: false, error: err.message });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4321);
  const srv = createServer();
  srv.listen(port, "127.0.0.1", () => {
    console.log(`TavernStream Onyx Console listening on http://127.0.0.1:${port}`);
  });
}
