// AgentProof Private Checks — plain Node HTTP service (zero dependencies).
//
// Routes:
//   GET  /              public landing / onboarding page
//   GET  /api/health    liveness + integration state (CONFIGURED | NOT_CONFIGURED)
//   GET  /api/status    same state detail; missing env var NAMES only, never values
//   GET  /api/analytics public traction numbers (zeros until real users)
//   POST /api/check     { did, rules } -> yes/no answers via Terminal 3.
//                       Counts as traction ONLY after a real T3 invoke succeeds.
//                       Returns 503 NOT_CONFIGURED until credentials exist.
//   POST /api/demo/check { profile, rules } -> local evaluation for demos.
//                       Clearly labelled demo, recorded as a local event,
//                       NEVER counted as a user or traction.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Analytics, hashDid } from "./analytics.js";
import { loadConfig, NotConfiguredError } from "./config.js";
import { evaluateChecks, ValidationError } from "./profile.js";
import { invokeCheck } from "./t3-client.js";

const MAX_BODY_BYTES = 16 * 1024;
const landingHtml = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "public", "index.html"),
  "utf8",
);

function sendJson(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new ValidationError("body", "too large");
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ValidationError("body", "expected JSON");
  }
}

export function createApp({ config = loadConfig(), analytics, checkFn = invokeCheck } = {}) {
  const store = analytics ?? new Analytics(config.analyticsFile);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");

      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
          "referrer-policy": "no-referrer",
        });
        return res.end(landingHtml);
      }

      if (req.method === "GET" && (url.pathname === "/api/health" || url.pathname === "/api/status")) {
        return sendJson(res, 200, {
          service: "agentproof-private-checks",
          t3: config.status,
        });
      }

      if (req.method === "GET" && url.pathname === "/api/analytics") {
        return sendJson(res, 200, {
          traction: store.summary(),
          note: "Unique DIDs are SHA-256 hashed. Local demo events are reported separately and never counted as users.",
        });
      }

      if (req.method === "POST" && url.pathname === "/api/check") {
        const body = await readJsonBody(req);
        hashDid(body.did); // validates DID shape before any metered call
        const result = await checkFn(config, body.did, body.rules);
        // Traction is recorded only here: after Terminal 3 actually answered.
        store.recordTraction("check_run", body.did);
        return sendJson(res, 200, { ...result, source: "terminal3" });
      }

      if (req.method === "POST" && url.pathname === "/api/demo/check") {
        const body = await readJsonBody(req);
        const result = evaluateChecks(body.profile, body.rules);
        store.recordLocal("demo_check");
        return sendJson(res, 200, {
          ...result,
          source: "local_demo",
          warning:
            "Local demo evaluation only. No Terminal 3 call was made and this does not count as traction or a user.",
        });
      }

      return sendJson(res, 404, { error: "not_found" });
    } catch (err) {
      if (err instanceof NotConfiguredError) {
        return sendJson(res, 503, {
          error: "NOT_CONFIGURED",
          message:
            "Terminal 3 integration is not configured yet. No live T3 call was made.",
          missing: err.missing,
        });
      }
      if (err instanceof ValidationError) {
        return sendJson(res, 400, { error: "validation", message: err.message });
      }
      if (err instanceof Error && err.message.startsWith("expected a did:t3n")) {
        return sendJson(res, 400, { error: "validation", message: err.message });
      }
      // Never echo upstream error bodies — they can contain request data.
      console.error("private-checks error:", err?.name || "Error");
      return sendJson(res, 502, { error: "upstream", message: "Terminal 3 call failed." });
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadConfig();
  createApp({ config }).listen(config.port, () => {
    console.log(
      `agentproof-private-checks listening on :${config.port} (T3: ${config.status.state})`,
    );
  });
}
