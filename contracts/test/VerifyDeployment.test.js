const { expect } = require("chai");
const hre = require("hardhat");
const {
  resolveVerificationTargets,
  verifyContractRoles,
  verifyDeploymentReceipt,
} = require("../scripts/lib/deploy-utils");

const DEPLOYER = "0x1111111111111111111111111111111111111111";
const SERVICE = "0x2222222222222222222222222222222222222222";
const CONTRACT = "0x3333333333333333333333333333333333333333";
const TX = "0x" + "ab".repeat(32);

function receiptCheck(overrides = {}) {
  return verifyDeploymentReceipt({
    name: "ActivityAnchor",
    txHash: TX,
    expectedAddress: CONTRACT,
    expectedDeployer: DEPLOYER,
    getTransaction: async () => ({ to: null, from: DEPLOYER }),
    getTransactionReceipt: async () => ({
      status: 1,
      contractAddress: CONTRACT,
    }),
    ...overrides,
  });
}

describe("verifyDeploymentReceipt", function () {
  it("passes for a successful creation transaction", async function () {
    expect(await receiptCheck()).to.deep.equal([]);
  });

  it("fails when the transaction does not exist", async function () {
    const problems = await receiptCheck({
      getTransaction: async () => null,
    });
    expect(problems.join(" ")).to.include("not found");
  });

  it("fails when the receipt is missing", async function () {
    const problems = await receiptCheck({
      getTransactionReceipt: async () => null,
    });
    expect(problems.join(" ")).to.include("no receipt");
  });

  it("fails on a reverted (status 0) receipt", async function () {
    const problems = await receiptCheck({
      getTransactionReceipt: async () => ({
        status: 0,
        contractAddress: CONTRACT,
      }),
    });
    expect(problems.join(" ")).to.include("status is 0");
  });

  it("fails when receipt contractAddress differs from expected", async function () {
    const problems = await receiptCheck({
      getTransactionReceipt: async () => ({
        status: 1,
        contractAddress: SERVICE,
      }),
    });
    expect(problems.join(" ")).to.include("contractAddress is");
  });

  it("fails when the tx is not a contract creation", async function () {
    const problems = await receiptCheck({
      getTransaction: async () => ({ to: CONTRACT, from: DEPLOYER }),
    });
    expect(problems.join(" ")).to.include("expected null");
  });

  it("fails when the deployer does not match", async function () {
    const problems = await receiptCheck({
      getTransaction: async () => ({ to: null, from: SERVICE }),
    });
    expect(problems.join(" ")).to.include("expected deployer");
  });

  it("fails on missing or malformed tx hash", async function () {
    for (const txHash of ["", "0x123", undefined]) {
      const problems = await receiptCheck({ txHash });
      expect(problems.join(" ")).to.include("missing or malformed");
    }
  });
});

describe("verifyContractRoles", function () {
  const base = {
    name: "Reputation",
    contractAddress: CONTRACT,
    roles: { admin: DEPLOYER, oracle: SERVICE },
    getCode: async () => "0x60016000",
    contract: {
      admin: async () => DEPLOYER,
      oracle: async () => SERVICE,
    },
  };

  it("passes when bytecode and roles match", async function () {
    expect(await verifyContractRoles(base)).to.deep.equal([]);
  });

  it("fails when bytecode is missing", async function () {
    const problems = await verifyContractRoles({
      ...base,
      getCode: async () => "0x",
    });
    expect(problems.join(" ")).to.include("no deployed bytecode");
  });

  it("fails on wrong role address", async function () {
    const problems = await verifyContractRoles({
      ...base,
      contract: { admin: async () => DEPLOYER, oracle: async () => DEPLOYER },
    });
    expect(problems.join(" ")).to.include("oracle() is");
  });

  it("fails on invalid contract address", async function () {
    const problems = await verifyContractRoles({
      ...base,
      contractAddress: "0x0000000000000000000000000000000000000000",
    });
    expect(problems.join(" ")).to.include("invalid or zero");
  });
});

describe("resolveVerificationTargets", function () {
  const record = {
    deployer: DEPLOYER,
    serviceWallet: SERVICE,
    contracts: {
      AgentRegistry: CONTRACT,
      ActivityAnchor: CONTRACT,
      Reputation: CONTRACT,
    },
    transactions: {
      AgentRegistry: { hash: TX },
      ActivityAnchor: { hash: TX },
      Reputation: { hash: TX },
    },
  };

  it("reads targets from a deployment record", function () {
    const t = resolveVerificationTargets({ env: {}, record });
    expect(t.addresses.ActivityAnchor).to.equal(CONTRACT);
    expect(t.txHashes.Reputation).to.equal(TX);
    expect(t.deployer).to.equal(DEPLOYER);
    expect(t.serviceWallet).to.equal(SERVICE);
  });

  it("env overrides win over the record", function () {
    const t = resolveVerificationTargets({
      env: {
        ACTIVITY_ANCHOR_ADDRESS: SERVICE,
        DEPLOYER_ADDRESS: SERVICE,
      },
      record,
    });
    expect(t.addresses.ActivityAnchor).to.equal(SERVICE);
    expect(t.deployer).to.equal(SERVICE);
  });

  it("works with env only, no record", function () {
    const t = resolveVerificationTargets({
      env: {
        AGENT_REGISTRY_ADDRESS: CONTRACT,
        ACTIVITY_ANCHOR_ADDRESS: CONTRACT,
        REPUTATION_ADDRESS: CONTRACT,
        AGENT_REGISTRY_DEPLOY_TX: TX,
        ACTIVITY_ANCHOR_DEPLOY_TX: TX,
        REPUTATION_DEPLOY_TX: TX,
        DEPLOYER_ADDRESS: DEPLOYER,
        SERVICE_WALLET_ADDRESS: SERVICE,
      },
      record: null,
    });
    expect(t.addresses.AgentRegistry).to.equal(CONTRACT);
    expect(t.txHashes.ActivityAnchor).to.equal(TX);
    expect(t.serviceWallet).to.equal(SERVICE);
  });
});

describe("full verification against local deployment", function () {
  it("verifies all three contracts, receipts, and roles", async function () {
    const [deployer, service] = await hre.ethers.getSigners();
    const deployed = {};
    for (const [name, args] of [
      ["AgentRegistry", []],
      ["ActivityAnchor", [service.address]],
      ["Reputation", [service.address]],
    ]) {
      const factory = await hre.ethers.getContractFactory(name);
      const contract = await factory.deploy(...args);
      const tx = contract.deploymentTransaction();
      await tx.wait();
      await contract.waitForDeployment();
      deployed[name] = {
        contract,
        address: await contract.getAddress(),
        txHash: tx.hash,
      };
    }

    const roles = {
      AgentRegistry: { admin: deployer.address },
      ActivityAnchor: {
        admin: deployer.address,
        anchorer: service.address,
      },
      Reputation: { admin: deployer.address, oracle: service.address },
    };

    for (const name of Object.keys(deployed)) {
      const { contract, address, txHash } = deployed[name];
      expect(
        await verifyDeploymentReceipt({
          name,
          txHash,
          expectedAddress: address,
          expectedDeployer: deployer.address,
          getTransaction: (h) => hre.ethers.provider.getTransaction(h),
          getTransactionReceipt: (h) =>
            hre.ethers.provider.getTransactionReceipt(h),
        })
      ).to.deep.equal([]);
      expect(
        await verifyContractRoles({
          name,
          contract,
          contractAddress: address,
          roles: roles[name],
          getCode: (a) => hre.ethers.provider.getCode(a),
        })
      ).to.deep.equal([]);
    }

    // Wrong expected anchorer must fail.
    const problems = await verifyContractRoles({
      name: "ActivityAnchor",
      contract: deployed.ActivityAnchor.contract,
      contractAddress: deployed.ActivityAnchor.address,
      roles: { anchorer: deployer.address },
      getCode: (a) => hre.ethers.provider.getCode(a),
    });
    expect(problems.join(" ")).to.include("anchorer() is");
  });
});
