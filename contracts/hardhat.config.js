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
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
      accounts: [
        process.env.LOCAL_PRIVATE_KEY ||
          "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
      ],
    },
    mechain: {
      url: ME_EVM_RPC_URL,
      chainId: 400,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
    },
  },
};
