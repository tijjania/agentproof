const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const {
  isLocalNetwork,
  validateDeploymentEnv,
  assertExpectedChainId,
  buildDeploymentRecord,
  verifyActivityAnchor,
} = require("./lib/deploy-utils");

/**
 * Deploy AgentRegistry, ActivityAnchor, and Reputation.
 *
 * Roles are deliberately separate on non-local networks:
 * - deployer (PRIVATE_KEY): contract admin; used only for deployment.
 * - service wallet (SERVICE_WALLET_ADDRESS): ActivityAnchor anchorer
 *   and Reputation oracle; its private key lives only in the backend
 *   (Render ME_EVM_PRIVATE_KEY), never in this repo.
 *
 * Preflight validation runs before any transaction. The deployment
 * record (deployments/<network>.json) is written only after every
 * contract is deployed AND verified on-chain (bytecode, anchorer,
 * admin, genesis chain head). Nothing is written on preflight
 * failure, and no address or tx hash is ever invented.
 */
async function main() {
  const network = hre.network.name;
  const local = isLocalNetwork(network);
  const rpcUrl = hre.network.config.url || process.env.ME_EVM_RPC_URL || "";
  const serviceWalletEnv = process.env.SERVICE_WALLET_ADDRESS || "";

  const [deployer] = await hre.ethers.getSigners();
  const deployerAddress = deployer ? deployer.address : "";

  const problems = validateDeploymentEnv({
    network,
    rpcUrl,
    privateKey: process.env.PRIVATE_KEY || "",
    serviceWallet: serviceWalletEnv,
    deployerAddress,
  });
  if (problems.length) {
    throw new Error(
      "NOT_DEPLOYED: deployment preflight failed:\n- " +
        problems.join("\n- ")
    );
  }
  if (!deployer) {
    throw new Error("NOT_DEPLOYED: no deployer account available.");
  }

  const providerNetwork = await hre.ethers.provider.getNetwork();
  const chainId = assertExpectedChainId(network, providerNetwork.chainId);

  const serviceWallet = local
    ? deployerAddress
    : hre.ethers.getAddress(serviceWalletEnv);

  const balance = await hre.ethers.provider.getBalance(deployerAddress);
  console.log("Network:", network, "| Chain ID:", chainId.toString());
  console.log("Deployer (admin):", deployerAddress);
  console.log("Service wallet (anchorer/oracle):", serviceWallet);
  console.log(
    "Deployer balance:",
    hre.ethers.formatEther(balance),
    local ? "ETH (local)" : "MEC (testnet)"
  );
  if (balance === 0n) {
    throw new Error(
      "NOT_DEPLOYED: deployer balance is zero. Fund the deployer " +
        "wallet from the Meta Earth testnet faucet first " +
        "(https://www.mec.me/en-US/faucet)."
    );
  }

  const contracts = {};
  const transactions = {};

  async function deploy(name, args) {
    const factory = await hre.ethers.getContractFactory(name);
    const contract = await factory.deploy(...args);
    const deployTx = contract.deploymentTransaction();
    console.log(`${name} deployment tx submitted:`, deployTx.hash);
    const receipt = await deployTx.wait();
    if (!receipt || receipt.status !== 1) {
      throw new Error(
        `${name} deployment transaction failed or reverted: ${deployTx.hash}`
      );
    }
    await contract.waitForDeployment();
    const address = await contract.getAddress();
    const code = await hre.ethers.provider.getCode(address);
    if (!code || code === "0x") {
      throw new Error(
        `${name} has no deployed bytecode at ${address} ` +
          `(tx ${deployTx.hash})`
      );
    }
    contracts[name] = address;
    transactions[name] = {
      hash: deployTx.hash,
      blockNumber: receipt.blockNumber,
      status: receipt.status,
    };
    console.log(`${name}:`, address, "| block", receipt.blockNumber);
    return contract;
  }

  await deploy("AgentRegistry", []);
  const anchor = await deploy("ActivityAnchor", [serviceWallet]);
  const reputation = await deploy("Reputation", [serviceWallet]);

  // Post-deployment verification against live chain state.
  const anchorProblems = await verifyActivityAnchor({
    contract: anchor,
    contractAddress: contracts.ActivityAnchor,
    expectedAnchorer: serviceWallet,
    expectedAdmin: deployerAddress,
    getCode: (addr) => hre.ethers.provider.getCode(addr),
  });
  if (anchorProblems.length) {
    throw new Error(
      "DEPLOYED_BUT_UNVERIFIED: ActivityAnchor verification failed:\n- " +
        anchorProblems.join("\n- ") +
        `\nDeployment tx: ${transactions.ActivityAnchor.hash}. ` +
        "Investigate before configuring the backend."
    );
  }
  const oracle = await reputation.oracle();
  if (oracle.toLowerCase() !== serviceWallet.toLowerCase()) {
    throw new Error(
      `DEPLOYED_BUT_UNVERIFIED: Reputation oracle() is ${oracle}, ` +
        `expected ${serviceWallet}`
    );
  }
  console.log(
    "Verification passed: bytecode present, anchorer and admin " +
      "correct, genesis chain head empty, oracle correct."
  );

  const artifact = await hre.artifacts.readArtifact("ActivityAnchor");
  const record = buildDeploymentRecord({
    network,
    chainId,
    deployer: deployerAddress,
    serviceWallet,
    contracts,
    transactions,
    activityAnchorAbi: artifact.abi,
  });

  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, network + ".json");
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
  console.log("Wrote", file);
  console.log(
    "Next: set ME_EVM_ACTIVITY_ANCHOR_ADDRESS=" +
      contracts.ActivityAnchor +
      " in the Render backend environment (see contracts/DEPLOYMENT.md)."
  );
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
