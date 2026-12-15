const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const {
  CONTRACT_NAMES,
  assertExpectedChainId,
  isValidAddress,
  resolveVerificationTargets,
  verifyActivityAnchor,
  verifyContractRoles,
  verifyDeploymentReceipt,
} = require("./lib/deploy-utils");

/**
 * Read-only verification of all three deployed AgentProof contracts:
 * AgentRegistry, ActivityAnchor, and Reputation.
 *
 * For each contract this checks, via the configured RPC:
 * - deployment transaction exists, is a contract-creation tx from the
 *   expected deployer, and its receipt has status 1 with a
 *   contractAddress matching the expected address;
 * - deployed bytecode exists at the address;
 * - roles: AgentRegistry.admin(), ActivityAnchor.admin() +
 *   anchorer(), Reputation.admin() + oracle();
 * - ActivityAnchor genesis chain head (fresh deployment).
 *
 * Targets come from deployments/<network>.json when present, with
 * environment overrides (env wins), so verification also works with
 * no deployment record:
 *   AGENT_REGISTRY_ADDRESS, ACTIVITY_ANCHOR_ADDRESS, REPUTATION_ADDRESS
 *   AGENT_REGISTRY_DEPLOY_TX, ACTIVITY_ANCHOR_DEPLOY_TX,
 *   REPUTATION_DEPLOY_TX
 *   DEPLOYER_ADDRESS, SERVICE_WALLET_ADDRESS
 *
 * Sends no transactions and needs no keys. Exits non-zero if any
 * check fails.
 *
 * IMPORTANT: this is RPC-based verification. Every answer comes from
 * the single configured RPC endpoint, so it proves consistency with
 * that endpoint's view of the chain — not independent verification.
 * Genuinely independent verification requires a second trusted RPC
 * (run this script against it via ME_EVM_RPC_URL and compare) or an
 * official block explorer. See contracts/DEPLOYMENT.md.
 */
async function main() {
  const network = hre.network.name;
  const file = path.join(__dirname, "..", "deployments", network + ".json");
  let record = null;
  if (fs.existsSync(file)) {
    record = JSON.parse(fs.readFileSync(file, "utf8"));
  }

  const { addresses, txHashes, deployer, serviceWallet } =
    resolveVerificationTargets({ env: process.env, record });

  const missing = CONTRACT_NAMES.filter(
    (name) => !isValidAddress(addresses[name])
  );
  if (missing.length) {
    throw new Error(
      "No valid address for: " +
        missing.join(", ") +
        `. Set the *_ADDRESS env vars or provide deployments/${network}.json ` +
        "from a real deployment."
    );
  }
  if (!isValidAddress(deployer) || !isValidAddress(serviceWallet)) {
    throw new Error(
      "Expected deployer and service wallet are required: set " +
        "DEPLOYER_ADDRESS and SERVICE_WALLET_ADDRESS, or provide a " +
        "deployment record containing them."
    );
  }

  const providerNetwork = await hre.ethers.provider.getNetwork();
  const chainId = assertExpectedChainId(network, providerNetwork.chainId);
  console.log("Network:", network, "| Chain ID:", chainId.toString());
  console.log("Expected deployer (admin):", deployer);
  console.log("Expected service wallet (anchorer/oracle):", serviceWallet);
  console.log(
    "Note: RPC-based verification only — all answers come from the " +
      "configured RPC endpoint."
  );

  const roleGetters = {
    AgentRegistry: { admin: deployer },
    ActivityAnchor: { admin: deployer, anchorer: serviceWallet },
    Reputation: { admin: deployer, oracle: serviceWallet },
  };

  const allProblems = [];
  for (const name of CONTRACT_NAMES) {
    const address = addresses[name];
    console.log(`\n${name}: ${address}`);
    console.log(`${name} deployment tx: ${txHashes[name] || "(none given)"}`);

    const receiptProblems = await verifyDeploymentReceipt({
      name,
      txHash: txHashes[name],
      expectedAddress: address,
      expectedDeployer: deployer,
      getTransaction: (hash) => hre.ethers.provider.getTransaction(hash),
      getTransactionReceipt: (hash) =>
        hre.ethers.provider.getTransactionReceipt(hash),
    });
    allProblems.push(...receiptProblems);

    const contract = await hre.ethers.getContractAt(name, address);
    const roleProblems = await verifyContractRoles({
      name,
      contract,
      contractAddress: address,
      roles: roleGetters[name],
      getCode: (addr) => hre.ethers.provider.getCode(addr),
    });
    allProblems.push(...roleProblems);

    for (const getter of Object.keys(roleGetters[name])) {
      try {
        console.log(`${name}.${getter}():`, await contract[getter]());
      } catch {
        console.log(`${name}.${getter}(): <call failed>`);
      }
    }

    if (name === "ActivityAnchor" && roleProblems.length === 0) {
      const anchorProblems = await verifyActivityAnchor({
        contract,
        contractAddress: address,
        expectedAnchorer: serviceWallet,
        expectedAdmin: deployer,
        getCode: (addr) => hre.ethers.provider.getCode(addr),
      });
      allProblems.push(
        ...anchorProblems.map((p) => `ActivityAnchor: ${p}`)
      );
    }
  }

  if (allProblems.length) {
    throw new Error(
      "VERIFICATION FAILED:\n- " + allProblems.join("\n- ")
    );
  }
  console.log(
    "\nVERIFICATION PASSED (RPC-based): all three deployment " +
      "transactions confirmed with status 1, bytecode present, " +
      "admin/anchorer/oracle as expected, genesis chain head empty."
  );
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
