require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

// Meta Earth Rollup EVM-compatible JSON-RPC (testnet).
// There is NO default here on purpose. The Hub Tendermint RPC
// (https://beta-hub-26657.explorer-testnet.me) is NOT an EVM endpoint and
// must never be used as one, and no numeric EVM chain ID for the Rollup
// was verified in the official docs — so none is invented here.
// Set ME_RPC_URL to the Rollup JSON-RPC URL from https://docs.mec.me
// (and PRIVATE_KEY to a funded testnet key) before deploying.
// Until then scripts/deploy.js exits NOT_DEPLOYED and writes nothing.
const ME_RPC_URL = process.env.ME_RPC_URL || "";
const PRIVATE_KEY = process.env.PRIVATE_KEY || "";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: "0.8.20",
  networks: {
    hardhat: {},
    mechain: {
      url: ME_RPC_URL,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
  },
};
