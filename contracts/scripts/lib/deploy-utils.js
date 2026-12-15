"use strict";

/**
 * Pure validation/record helpers for AgentProof contract deployment.
 * Kept free of Hardhat imports so they can be unit-tested directly.
 * Nothing here reads or logs private keys beyond checking that a
 * configured key is not a well-known public development key.
 */

const MECHAIN_CHAIN_ID = 400n;

// Well-known Hardhat/Anvil development private keys. These are public;
// anyone can drain funds sent to their addresses. They must never be
// used on Meta Earth testnet (or any non-local network).
const KNOWN_DEV_PRIVATE_KEYS = new Set(
  [
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
    "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  ].map((k) => k.toLowerCase())
);

const LOCAL_NETWORKS = new Set(["hardhat", "localhost"]);

function isLocalNetwork(network) {
  return LOCAL_NETWORKS.has(network);
}

function normalizePrivateKey(key) {
  if (typeof key !== "string") return "";
  const trimmed = key.trim().toLowerCase();
  if (!trimmed) return "";
  return trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
}

function isKnownDevPrivateKey(key) {
  return KNOWN_DEV_PRIVATE_KEYS.has(normalizePrivateKey(key));
}

function isValidAddress(address) {
  return (
    typeof address === "string" &&
    /^0x[0-9a-fA-F]{40}$/.test(address.trim()) &&
    address.trim().toLowerCase() !==
      "0x0000000000000000000000000000000000000000"
  );
}

/**
 * Validate deployment environment before any transaction is sent.
 * Returns a list of human-readable problems; empty means OK.
 * Never includes secret values in messages.
 */
function validateDeploymentEnv({
  network,
  rpcUrl,
  privateKey,
  serviceWallet,
  deployerAddress,
}) {
  const problems = [];
  const local = isLocalNetwork(network);

  if (!network) problems.push("network name is required");

  if (!local) {
    if (!rpcUrl) {
      problems.push(
        "ME_EVM_RPC_URL is required for non-local deployment " +
          "(Meta Earth EVM JSON-RPC; NOT the Hub Tendermint RPC)"
      );
    }
    if (!normalizePrivateKey(privateKey)) {
      problems.push(
        "PRIVATE_KEY is required (dedicated testnet deployer wallet, " +
          "set via environment only)"
      );
    } else if (isKnownDevPrivateKey(privateKey)) {
      problems.push(
        "PRIVATE_KEY is a well-known public Hardhat development key; " +
          "refusing to use it on a non-local network"
      );
    }
    if (!serviceWallet) {
      problems.push(
        "SERVICE_WALLET_ADDRESS is required (backend anchorer/oracle " +
          "wallet, separate from the deployer)"
      );
    }
  }

  if (serviceWallet && !isValidAddress(serviceWallet)) {
    problems.push(
      "SERVICE_WALLET_ADDRESS must be a valid non-zero EVM address"
    );
  }

  if (
    !local &&
    serviceWallet &&
    deployerAddress &&
    serviceWallet.trim().toLowerCase() ===
      deployerAddress.trim().toLowerCase()
  ) {
    problems.push(
      "SERVICE_WALLET_ADDRESS must differ from the deployer: the " +
        "backend anchorer key lives on Render and must not be the " +
        "contract admin/deployer key"
    );
  }

  return problems;
}

function assertExpectedChainId(network, actualChainId) {
  const actual = BigInt(actualChainId);
  if (network === "mechain" && actual !== MECHAIN_CHAIN_ID) {
    throw new Error(
      `NOT_DEPLOYED: expected Meta Earth EVM chain ID 400, received ${actual}. ` +
        "Refusing to deploy to the wrong network."
    );
  }
  if (network === "localhost" && actual !== 31337n) {
    throw new Error(
      `NOT_DEPLOYED: expected local Hardhat chain ID 31337, received ${actual}.`
    );
  }
  return actual;
}

function buildDeploymentRecord({
  network,
  chainId,
  deployer,
  serviceWallet,
  contracts,
  transactions,
  activityAnchorAbi,
  deployedAt,
}) {
  return {
    network,
    chainId: BigInt(chainId).toString(),
    deployer,
    serviceWallet,
    deployedAt: deployedAt || new Date().toISOString(),
    contracts,
    transactions,
    abi: { ActivityAnchor: activityAnchorAbi },
    note:
      "Real deployment addresses and transaction hashes returned by " +
      "the network. Do not edit by hand.",
  };
}

/**
 * Verify a deployed ActivityAnchor against expectations using an
 * ethers-like contract object. Returns a list of problems; empty = OK.
 * `getCode(address)` must resolve to deployed bytecode hex.
 */
async function verifyActivityAnchor({
  contract,
  contractAddress,
  expectedAnchorer,
  expectedAdmin,
  getCode,
}) {
  const problems = [];

  if (!isValidAddress(contractAddress)) {
    problems.push("contract address is invalid or zero");
    return problems;
  }

  const code = await getCode(contractAddress);
  if (!code || code === "0x") {
    problems.push("no deployed bytecode at contract address");
    return problems;
  }

  const anchorer = await contract.anchorer();
  if (
    expectedAnchorer &&
    anchorer.toLowerCase() !== expectedAnchorer.toLowerCase()
  ) {
    problems.push(
      `anchorer() is ${anchorer}, expected backend signer ${expectedAnchorer}`
    );
  }

  if (expectedAdmin) {
    const admin = await contract.admin();
    if (admin.toLowerCase() !== expectedAdmin.toLowerCase()) {
      problems.push(`admin() is ${admin}, expected deployer ${expectedAdmin}`);
    }
  }

  // A fresh deployment has an empty chain head for every agent.
  const genesisHead = await contract.getLastAnchor(
    "0x" + "00".repeat(32)
  );
  if (genesisHead !== "0x" + "00".repeat(32)) {
    problems.push(
      `initial chain head for zero agent is ${genesisHead}, expected zero`
    );
  }
  const count = await contract.getAnchorCount("0x" + "00".repeat(32));
  if (BigInt(count) !== 0n) {
    problems.push(`initial anchor count is ${count}, expected 0`);
  }

  return problems;
}

/**
 * Verify a contract deployment transaction and its receipt.
 * `getTransaction(hash)` / `getTransactionReceipt(hash)` are
 * ethers-like provider methods. Returns problems; empty = OK.
 *
 * Consistency rules for a direct contract-creation transaction:
 * - transaction exists, receipt exists, receipt status is 1;
 * - transaction `to` is null (creation) — a non-null `to` means this
 *   was not a direct deployment of the claimed contract;
 * - receipt `contractAddress` equals the expected deployed address;
 * - if an expected deployer is given, transaction `from` matches it.
 */
async function verifyDeploymentReceipt({
  name,
  txHash,
  expectedAddress,
  expectedDeployer,
  getTransaction,
  getTransactionReceipt,
}) {
  const problems = [];
  if (!txHash || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    problems.push(`${name}: deployment tx hash missing or malformed`);
    return problems;
  }

  const tx = await getTransaction(txHash);
  if (!tx) {
    problems.push(`${name}: deployment transaction ${txHash} not found`);
    return problems;
  }
  if (tx.to !== null && tx.to !== undefined) {
    problems.push(
      `${name}: deployment transaction destination is ${tx.to}, ` +
        "expected null (contract creation)"
    );
  }
  if (
    expectedDeployer &&
    tx.from &&
    tx.from.toLowerCase() !== expectedDeployer.toLowerCase()
  ) {
    problems.push(
      `${name}: deployment transaction sender is ${tx.from}, ` +
        `expected deployer ${expectedDeployer}`
    );
  }

  const receipt = await getTransactionReceipt(txHash);
  if (!receipt) {
    problems.push(
      `${name}: no receipt for deployment transaction ${txHash} ` +
        "(pending, dropped, or unknown to this RPC)"
    );
    return problems;
  }
  if (Number(receipt.status) !== 1) {
    problems.push(
      `${name}: deployment receipt status is ${receipt.status}, expected 1`
    );
  }
  if (!receipt.contractAddress) {
    problems.push(
      `${name}: receipt has no contractAddress; not a deployment receipt`
    );
  } else if (
    expectedAddress &&
    receipt.contractAddress.toLowerCase() !==
      expectedAddress.toLowerCase()
  ) {
    problems.push(
      `${name}: receipt contractAddress is ${receipt.contractAddress}, ` +
        `expected ${expectedAddress}`
    );
  }
  return problems;
}

/**
 * Verify bytecode + role getters for one deployed contract.
 * `roles` maps getter name -> expected address (skip falsy expected).
 */
async function verifyContractRoles({
  name,
  contract,
  contractAddress,
  roles,
  getCode,
}) {
  const problems = [];
  if (!isValidAddress(contractAddress)) {
    problems.push(`${name}: contract address is invalid or zero`);
    return problems;
  }
  const code = await getCode(contractAddress);
  if (!code || code === "0x") {
    problems.push(`${name}: no deployed bytecode at ${contractAddress}`);
    return problems;
  }
  for (const [getter, expected] of Object.entries(roles || {})) {
    if (!expected) continue;
    if (!isValidAddress(expected)) {
      problems.push(`${name}: expected ${getter} address is invalid`);
      continue;
    }
    const actual = await contract[getter]();
    if (actual.toLowerCase() !== expected.toLowerCase()) {
      problems.push(
        `${name}: ${getter}() is ${actual}, expected ${expected}`
      );
    }
  }
  return problems;
}

const CONTRACT_NAMES = ["AgentRegistry", "ActivityAnchor", "Reputation"];

/**
 * Resolve expected addresses/roles from env overrides + deployment
 * record. Env wins. Returns { addresses, txHashes, deployer,
 * serviceWallet } with empty strings for unknown values.
 */
function resolveVerificationTargets({ env, record }) {
  const contracts = (record && record.contracts) || {};
  const transactions = (record && record.transactions) || {};
  const envAddr = {
    AgentRegistry: env.AGENT_REGISTRY_ADDRESS,
    ActivityAnchor: env.ACTIVITY_ANCHOR_ADDRESS,
    Reputation: env.REPUTATION_ADDRESS,
  };
  const envTx = {
    AgentRegistry: env.AGENT_REGISTRY_DEPLOY_TX,
    ActivityAnchor: env.ACTIVITY_ANCHOR_DEPLOY_TX,
    Reputation: env.REPUTATION_DEPLOY_TX,
  };
  const addresses = {};
  const txHashes = {};
  for (const name of CONTRACT_NAMES) {
    addresses[name] = envAddr[name] || contracts[name] || "";
    txHashes[name] =
      envTx[name] ||
      (transactions[name] && transactions[name].hash) ||
      "";
  }
  return {
    addresses,
    txHashes,
    deployer: env.DEPLOYER_ADDRESS || (record && record.deployer) || "",
    serviceWallet:
      env.SERVICE_WALLET_ADDRESS ||
      (record && record.serviceWallet) ||
      "",
  };
}

module.exports = {
  MECHAIN_CHAIN_ID,
  KNOWN_DEV_PRIVATE_KEYS,
  CONTRACT_NAMES,
  isLocalNetwork,
  normalizePrivateKey,
  isKnownDevPrivateKey,
  isValidAddress,
  validateDeploymentEnv,
  assertExpectedChainId,
  buildDeploymentRecord,
  verifyActivityAnchor,
  verifyDeploymentReceipt,
  verifyContractRoles,
  resolveVerificationTargets,
};
