const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

// Example: anchor one activity record on-chain.
// Usage:
//   ANCHOR_AGENT_ID=<bytes32 hex> ANCHOR_RECORD_HASH=<bytes32 hex> \
//   ANCHOR_PREV_HASH=<bytes32 hex> npx hardhat run scripts/anchor.js --network mechain
// Requires deployments/<network>.json from a real deployment and a funded
// deployer key in .env. Prints the real tx hash; never invents one.
async function main() {
  const network = hre.network.name;
  const file = path.join(__dirname, "..", "deployments", network + ".json");
  if (!fs.existsSync(file)) {
    console.error(
      "NOT_DEPLOYED: no deployments/" + network + ".json found. " +
        "Run scripts/deploy.js first on a network with a funded key."
    );
    process.exit(1);
  }
  const deployment = JSON.parse(fs.readFileSync(file, "utf8"));
  const { agentId, recordHash, prevHash } = {
    agentId: process.env.ANCHOR_AGENT_ID,
    recordHash: process.env.ANCHOR_RECORD_HASH,
    prevHash: process.env.ANCHOR_PREV_HASH || "0x" + "00".repeat(32),
  };
  if (!agentId || !recordHash) {
    console.error("Set ANCHOR_AGENT_ID and ANCHOR_RECORD_HASH (bytes32 hex).");
    process.exit(1);
  }

  const anchor = await hre.ethers.getContractAt(
    "ActivityAnchor",
    deployment.contracts.ActivityAnchor
  );
  const tx = await anchor.anchorActivity(agentId, recordHash, prevHash);
  console.log("Anchor tx submitted:", tx.hash);
  const receipt = await tx.wait();
  console.log("Confirmed in block", receipt.blockNumber, "| status:", receipt.status);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
