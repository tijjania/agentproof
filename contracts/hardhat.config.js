require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

// Meta Earth EVM Testnet
// This is separate from the Meta Earth Hub Tendermint RPC.
const ME_EVM_RPC_URL =
  process.env.ME_EVM_RPC_URL || "http://118.175.0.249:8545";

const PRIVATE_KEY = process.env.PRIVATE_KEY || "";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: "0.8.20",
  networks: {
    hardhat: {},
    mechain: {
      url: ME_EVM_RPC_URL,
      chainId: 400,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
  },
};
