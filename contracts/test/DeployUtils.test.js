const { expect } = require("chai");
const {
  MECHAIN_CHAIN_ID,
  isKnownDevPrivateKey,
  isValidAddress,
  validateDeploymentEnv,
  assertExpectedChainId,
  buildDeploymentRecord,
  verifyActivityAnchor,
} = require("../scripts/lib/deploy-utils");

const DEPLOYER = "0x1111111111111111111111111111111111111111";
const SERVICE = "0x2222222222222222222222222222222222222222";
const HARDHAT_KEY_0 =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const REAL_LOOKING_KEY = "0x" + "12".repeat(32);

describe("deploy-utils: environment validation", function () {
  it("accepts a complete mechain configuration", function () {
    const problems = validateDeploymentEnv({
      network: "mechain",
      rpcUrl: "http://118.175.0.249:8545",
      privateKey: REAL_LOOKING_KEY,
      serviceWallet: SERVICE,
      deployerAddress: DEPLOYER,
    });
    expect(problems).to.deep.equal([]);
  });

  it("rejects missing RPC, key, and service wallet on mechain", function () {
    const problems = validateDeploymentEnv({
      network: "mechain",
      rpcUrl: "",
      privateKey: "",
      serviceWallet: "",
      deployerAddress: DEPLOYER,
    });
    expect(problems).to.have.length(3);
    expect(problems.join(" ")).to.include("ME_EVM_RPC_URL");
    expect(problems.join(" ")).to.include("PRIVATE_KEY");
    expect(problems.join(" ")).to.include("SERVICE_WALLET_ADDRESS");
  });

  it("rejects the public Hardhat development key on mechain", function () {
    expect(isKnownDevPrivateKey(HARDHAT_KEY_0)).to.equal(true);
    expect(
      isKnownDevPrivateKey(HARDHAT_KEY_0.slice(2).toUpperCase())
    ).to.equal(true);
    const problems = validateDeploymentEnv({
      network: "mechain",
      rpcUrl: "http://118.175.0.249:8545",
      privateKey: HARDHAT_KEY_0,
      serviceWallet: SERVICE,
      deployerAddress: DEPLOYER,
    });
    expect(problems.join(" ")).to.include("development key");
    // The key itself must never appear in an error message.
    expect(problems.join(" ")).to.not.include(HARDHAT_KEY_0.slice(2, 20));
  });

  it("rejects deployer == service wallet on mechain", function () {
    const problems = validateDeploymentEnv({
      network: "mechain",
      rpcUrl: "http://118.175.0.249:8545",
      privateKey: REAL_LOOKING_KEY,
      serviceWallet: DEPLOYER,
      deployerAddress: DEPLOYER,
    });
    expect(problems.join(" ")).to.include("must differ from the deployer");
  });

  it("rejects invalid and zero service wallet addresses", function () {
    for (const bad of ["0x123", "not-an-address",
      "0x0000000000000000000000000000000000000000"]) {
      expect(isValidAddress(bad)).to.equal(false);
      const problems = validateDeploymentEnv({
        network: "mechain",
        rpcUrl: "http://118.175.0.249:8545",
        privateKey: REAL_LOOKING_KEY,
        serviceWallet: bad,
        deployerAddress: DEPLOYER,
      });
      expect(problems.join(" ")).to.include("valid non-zero");
    }
    expect(isValidAddress(SERVICE)).to.equal(true);
  });

  it("allows local networks without env configuration", function () {
    for (const network of ["hardhat", "localhost"]) {
      const problems = validateDeploymentEnv({
        network,
        rpcUrl: "",
        privateKey: "",
        serviceWallet: "",
        deployerAddress: DEPLOYER,
      });
      expect(problems).to.deep.equal([]);
    }
  });
});

describe("deploy-utils: chain ID validation", function () {
  it("accepts chain ID 400 for mechain", function () {
    expect(assertExpectedChainId("mechain", 400n)).to.equal(400n);
    expect(MECHAIN_CHAIN_ID).to.equal(400n);
  });

  it("rejects wrong chain ID for mechain", function () {
    expect(() => assertExpectedChainId("mechain", 1n)).to.throw(
      /expected Meta Earth EVM chain ID 400/
    );
    expect(() => assertExpectedChainId("mechain", 31337n)).to.throw(
      /Refusing to deploy/
    );
  });

  it("rejects non-local chain ID for localhost", function () {
    expect(assertExpectedChainId("localhost", 31337n)).to.equal(31337n);
    expect(() => assertExpectedChainId("localhost", 400n)).to.throw(
      /31337/
    );
  });
});

describe("deploy-utils: deployment record", function () {
  it("records addresses, tx hashes, chain ID, and ABI", function () {
    const record = buildDeploymentRecord({
      network: "mechain",
      chainId: 400n,
      deployer: DEPLOYER,
      serviceWallet: SERVICE,
      contracts: { ActivityAnchor: SERVICE },
      transactions: {
        ActivityAnchor: { hash: "0xabc", blockNumber: 10, status: 1 },
      },
      activityAnchorAbi: [{ type: "function", name: "anchorer" }],
      deployedAt: "2026-12-15T00:00:00.000Z",
    });
    expect(record.chainId).to.equal("400");
    expect(record.contracts.ActivityAnchor).to.equal(SERVICE);
    expect(record.transactions.ActivityAnchor.hash).to.equal("0xabc");
    expect(record.abi.ActivityAnchor).to.have.length(1);
    expect(JSON.stringify(record)).to.not.include("PRIVATE_KEY");
  });
});

describe("deploy-utils: verifyActivityAnchor", function () {
  const ZERO32 = "0x" + "00".repeat(32);
  function fakeContract(overrides = {}) {
    return {
      anchorer: async () => SERVICE,
      admin: async () => DEPLOYER,
      getLastAnchor: async () => ZERO32,
      getAnchorCount: async () => 0n,
      ...overrides,
    };
  }
  const base = {
    contractAddress: SERVICE,
    expectedAnchorer: SERVICE,
    expectedAdmin: DEPLOYER,
    getCode: async () => "0x60016000",
  };

  it("passes for a correctly deployed contract", async function () {
    const problems = await verifyActivityAnchor({
      ...base,
      contract: fakeContract(),
    });
    expect(problems).to.deep.equal([]);
  });

  it("fails when no bytecode exists", async function () {
    const problems = await verifyActivityAnchor({
      ...base,
      contract: fakeContract(),
      getCode: async () => "0x",
    });
    expect(problems.join(" ")).to.include("no deployed bytecode");
  });

  it("fails on anchorer or admin mismatch", async function () {
    let problems = await verifyActivityAnchor({
      ...base,
      contract: fakeContract({ anchorer: async () => DEPLOYER }),
    });
    expect(problems.join(" ")).to.include("anchorer()");
    problems = await verifyActivityAnchor({
      ...base,
      contract: fakeContract({ admin: async () => SERVICE }),
    });
    expect(problems.join(" ")).to.include("admin()");
  });

  it("fails on non-genesis chain head", async function () {
    const problems = await verifyActivityAnchor({
      ...base,
      contract: fakeContract({
        getLastAnchor: async () => "0x" + "11".repeat(32),
      }),
    });
    expect(problems.join(" ")).to.include("initial chain head");
  });
});
