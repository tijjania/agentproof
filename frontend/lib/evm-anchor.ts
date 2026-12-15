// EVM anchoring state model for the UI.
//
// This is deliberately separate from Hub checkpointing: a Hub
// checkpoint (block height + hash from the Tendermint chain) is NOT
// an EVM transaction and must never be labelled as one. EVM anchor
// states come only from the backend EvmAnchor record, which exists
// only after a real broadcast attempt against ActivityAnchor.

export type EvmAnchorStatus =
  | "not_anchored"
  | "pending"
  | "confirmed"
  | "failed"
  | "verification_error";

export interface EvmAnchor {
  id: string;
  activity_id: string;
  agent_id: string;
  agent_id_bytes32: string;
  record_hash: string;
  prev_hash: string;
  chain_id: number;
  contract_address: string;
  tx_hash: string | null;
  block_number: number | null;
  block_hash: string | null;
  status: string;
  verified: boolean;
  created_at: string;
}

const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function isValidTxHash(value: string | null | undefined): boolean {
  return typeof value === "string" && TX_HASH_RE.test(value);
}

export function isValidAddress(value: string | null | undefined): boolean {
  return (
    typeof value === "string" &&
    ADDRESS_RE.test(value) &&
    value.toLowerCase() !== "0x0000000000000000000000000000000000000000"
  );
}

/**
 * Derive the display state from a backend EvmAnchor record.
 * A record claiming "confirmed" without a real tx hash, block, and
 * verified flag is a verification error, never a success.
 */
export function evmAnchorState(
  anchor: EvmAnchor | null | undefined
): EvmAnchorStatus {
  if (!anchor) return "not_anchored";
  switch (anchor.status) {
    case "confirmed":
      return anchor.verified &&
        anchor.chain_id === 400 &&
        isValidTxHash(anchor.tx_hash) &&
        anchor.block_number !== null &&
        isValidAddress(anchor.contract_address)
        ? "confirmed"
        : "verification_error";
    case "prepared":
    case "pending":
    case "broadcast":
      return "pending";
    case "failed":
    case "reverted":
      return "failed";
    default:
      return "verification_error";
  }
}

export const EVM_ANCHOR_LABELS: Record<EvmAnchorStatus, string> = {
  not_anchored: "Not Anchored",
  pending: "Pending",
  confirmed: "Confirmed",
  failed: "Failed",
  verification_error: "Verification Error",
};

export function evmAnchorDescription(state: EvmAnchorStatus): string {
  switch (state) {
    case "not_anchored":
      return "No EVM anchor transaction exists for this activity yet. A Hub checkpoint, if present, is not an EVM anchor.";
    case "pending":
      return "An EVM anchor transaction has been prepared or broadcast and is awaiting a confirmed receipt.";
    case "confirmed":
      return "Anchored on Meta Earth EVM Testnet (chain ID 400) with a verified receipt. Verification is RPC-based, not independent explorer verification.";
    case "failed":
      return "The EVM anchor transaction failed or reverted. The activity is not anchored on-chain.";
    case "verification_error":
      return "The anchor record could not be verified against the contract. Do not treat this activity as anchored.";
  }
}

/**
 * Map a backend error to a safe, user-facing message. Never surface
 * stack traces, raw RPC URLs, or internal exception text.
 */
export function evmAnchorErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/not configured/i.test(raw)) {
    return "EVM anchoring is not configured on the backend yet (contracts not deployed). Hub checkpointing remains available.";
  }
  if (/approval/i.test(raw)) {
    return "This activity needs an approved approval record before EVM anchoring.";
  }
  if (/chain head|anchor earlier/i.test(raw)) {
    return "Activities must be EVM-anchored in order. Anchor earlier activities first.";
  }
  if (/signer does not match|anchorer/i.test(raw)) {
    return "Backend signer does not match the contract's authorized anchorer. Contact the operator.";
  }
  if (/wrong evm network|chain/i.test(raw)) {
    return "The configured RPC is not on Meta Earth EVM Testnet (chain ID 400).";
  }
  if (/rpc|timeout|timed out|connect/i.test(raw)) {
    return "The EVM RPC service is unavailable right now. Try again later; nothing was anchored.";
  }
  if (/forbidden|403/i.test(raw)) {
    return "You are not authorized to anchor this activity.";
  }
  return "EVM anchoring failed. Nothing was anchored; try again or contact the operator.";
}
