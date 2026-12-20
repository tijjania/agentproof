// Traction analytics for the T3 grant's 80% traction score.
//
// Rules that keep these numbers honest:
// - Only events backed by a real Terminal 3 call count as traction.
//   recordTraction() is called by the server only after a T3 invoke /
//   delegation call has actually succeeded.
// - Local/demo activity goes through recordLocal() and is reported in a
//   separate bucket that is never merged into user counts.
// - DIDs are SHA-256 hashed before storage; raw DIDs are never persisted.
//   (A DID is a public identifier, but hashing keeps the analytics store
//   from becoming a user list if it leaks.)

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export const TRACTION_EVENT_TYPES = Object.freeze([
  "profile_stored",
  "grant_created",
  "check_run",
  "grant_revoked",
  "profile_forgotten",
]);

export function hashDid(did) {
  if (typeof did !== "string" || !/^did:t3n:[0-9a-fA-F]{40}$/.test(did)) {
    throw new Error("expected a did:t3n:<40 hex> DID");
  }
  return createHash("sha256").update(did.toLowerCase()).digest("hex");
}

export class Analytics {
  /** @param {string|null} filePath JSONL event store, or null for in-memory only. */
  constructor(filePath = null) {
    this.filePath = filePath;
    this.events = [];
    if (filePath && existsSync(filePath)) {
      for (const line of readFileSync(filePath, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          this.events.push(JSON.parse(line));
        } catch {
          // Skip a torn last line rather than refusing to start.
        }
      }
    }
  }

  #append(event) {
    this.events.push(event);
    if (this.filePath) {
      mkdirSync(dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, JSON.stringify(event) + "\n");
    }
    return event;
  }

  /** Record a traction event. Call ONLY after the real T3 call succeeded. */
  recordTraction(type, did, at = new Date()) {
    if (!TRACTION_EVENT_TYPES.includes(type)) throw new Error(`unknown traction event: ${type}`);
    return this.#append({
      kind: "traction",
      type,
      did_hash: hashDid(did),
      day: at.toISOString().slice(0, 10),
      at: at.toISOString(),
    });
  }

  /** Record local/demo activity. Never counted as users or traction. */
  recordLocal(type, at = new Date()) {
    return this.#append({
      kind: "local",
      type: String(type).slice(0, 64),
      day: at.toISOString().slice(0, 10),
      at: at.toISOString(),
    });
  }

  summary() {
    const traction = this.events.filter((e) => e.kind === "traction");
    const local = this.events.filter((e) => e.kind === "local");
    const byType = Object.fromEntries(TRACTION_EVENT_TYPES.map((t) => [t, 0]));
    const checksPerDay = {};
    for (const e of traction) {
      if (e.type in byType) byType[e.type] += 1;
      if (e.type === "check_run") checksPerDay[e.day] = (checksPerDay[e.day] || 0) + 1;
    }
    return {
      // Real, T3-backed numbers. Zeros until real users exist — by design.
      unique_dids: new Set(traction.map((e) => e.did_hash)).size,
      checks_run: byType.check_run,
      grants_created: byType.grant_created,
      grants_revoked: byType.grant_revoked,
      profiles_stored: byType.profile_stored,
      profiles_forgotten: byType.profile_forgotten,
      checks_per_day: checksPerDay,
      // Clearly separated; never users, never traction.
      local_demo_events: local.length,
    };
  }
}
