const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const network = hre.network.name;
  const rpcUrl = hre.network.config.url;
  const accounts = hre.network.config.accounts || [];

  if (network !== "hardhat" && network !== "localhost") {
    if (!rpcUrl || !accounts.length) {
      throw new Error(
        "NOT_DEPLOYED: configure ME_EVM_RPC_URL and PRIVATE_KEY in .env."
      );
    }
  }

  const providerNetwork = await hre.ethers.provider.getNetwork();
  const chainId = providerNetwork.chainId;

  if (network === "mechain" && chainId !== 400n) {
    throw new Error(
      `NOT_DEPLOYED: expected Meta Earth EVM chain ID 400, received ${chainId}.`
    );
  }

  const [deployer] = await hre.ethers.getSigners();

  if (!deployer) {
    throw new Error("NOT_DEPLOYED: no deployer account available.");
  }

  let serviceWallet = deployer.address;

  if (network === "mechain") {
    const configuredWallet = process.env.SERVICE_WALLET_ADDRESS;

    if (!configuredWallet) {
      throw new Error(
        "NOT_DEPLOYED: SERVICE_WALLET_ADDRESS is required for mechain."
      );
    }

    serviceWallet = hre.ethers.getAddress(configuredWallet);

    if (serviceWallet === hre.ethers.ZeroAddress) {
      throw new Error("NOT_DEPLOYED: service wallet cannot be zero address.");
    }

    if (serviceWallet.toLowerCase() === deployer.address.toLowerCase()) {
      throw new Error(
        "NOT_DEPLOYED: service wallet must be different from the deployer."
      );
    }
  }
  console.log("Deploying with account:", deployer.address);
  console.log("Backend service wallet:", serviceWallet);
  console.log("Network:", network, "| Chain ID:", chainId.toString());

  const Registry = await hre.ethers.getContractFactory("AgentRegistry");
  const registry = await Registry.deploy();
  await registry.waitForDeployment();
  const registryAddr = await registry.getAddress();

  const Anchor = await hre.ethers.getContractFactory("ActivityAnchor");
  const anchor = await Anchor.deploy(serviceWallet);
  await anchor.waitForDeployment();
  const anchorAddr = await anchor.getAddress();

  const Reputation = await hre.ethers.getContractFactory("Reputation");
  const reputation = await Reputation.deploy(serviceWallet);
  await reputation.waitForDeployment();
  const reputationAddr = await reputation.getAddress();

  const out = {
    network,
    chainId: chainId.toString(),
    deployer: deployer.address,
    serviceWallet,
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

  console.log("AgentRegistry:", registryAddr);
  console.log("ActivityAnchor:", anchorAddr);
  console.log("Reputation:", reputationAddr);
  console.log("Wrote", file);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
