const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

// Deploys AgentRegistry, ActivityAnchor and Reputation to the configured
// network. Writes deployments/<network>.json ONLY with real addresses
// returned by the deploy. If no RPC/key is available it exits with a clear
// NOT_DEPLOYED message and writes nothing (never fake addresses).
async function main() {
  const network = hre.network.name;
  const rpcUrl = hre.network.config.url;
  const accounts = hre.network.config.accounts || [];

  if (network !== "hardhat" && network !== "localhost") {
    if (!rpcUrl || !accounts.length) {
      console.error(
        "NOT_DEPLOYED: no RPC URL or deployer key configured for network '" +
          network +
          "'. Set ME_RPC_URL and PRIVATE_KEY in .env (see .env.example) " +
          "and use a funded Meta Earth testnet wallet."
      );
      process.exit(1);
    }
  }

  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying with account:", deployer.address);
  console.log("Network:", network, "| RPC:", rpcUrl || "(local hardhat)");

  const Registry = await hre.ethers.getContractFactory("AgentRegistry");
  const registry = await Registry.deploy();
  await registry.waitForDeployment();
  const registryAddr = await registry.getAddress();
  console.log("AgentRegistry deployed:", registryAddr);

  const Anchor = await hre.ethers.getContractFactory("ActivityAnchor");
  const anchor = await Anchor.deploy(deployer.address);
  await anchor.waitForDeployment();
  const anchorAddr = await anchor.getAddress();
  console.log("ActivityAnchor deployed:", anchorAddr);

  const Reputation = await hre.ethers.getContractFactory("Reputation");
  const reputation = await Reputation.deploy(deployer.address);
  await reputation.waitForDeployment();
  const reputationAddr = await reputation.getAddress();
  console.log("Reputation deployed:", reputationAddr);

  const out = {
    network,
    chainId: (await hre.ethers.provider.getNetwork()).chainId.toString(),
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    contracts: {
      AgentRegistry: registryAddr,
      ActivityAnchor: anchorAddr,
      Reputation: reputationAddr,
    },
    note: "Real deployment addresses returned by the network. Do not edit by hand.",
  };

  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, network + ".json");
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log("Wrote", file);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
