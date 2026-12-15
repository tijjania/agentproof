const { expect } = require("chai");
const hre = require("hardhat");
const {
  verifyActivityAnchor,
  buildDeploymentRecord,
} = require("../scripts/lib/deploy-utils");

describe("Deployment (local Hardhat network)", function () {
  it("deploys ActivityAnchor with separate deployer and anchorer", async function () {
    const [deployer, service] = await hre.ethers.getSigners();
    const factory = await hre.ethers.getContractFactory("ActivityAnchor");
    const anchor = await factory.deploy(service.address);
    const receipt = await anchor.deploymentTransaction().wait();
    await anchor.waitForDeployment();
    const address = await anchor.getAddress();

    expect(receipt.status).to.equal(1);
    expect(await hre.ethers.provider.getCode(address)).to.not.equal("0x");
    expect(await anchor.anchorer()).to.equal(service.address);
    expect(await anchor.admin()).to.equal(deployer.address);
    expect(deployer.address).to.not.equal(service.address);

    const problems = await verifyActivityAnchor({
      contract: anchor,
      contractAddress: address,
      expectedAnchorer: service.address,
      expectedAdmin: deployer.address,
      getCode: (addr) => hre.ethers.provider.getCode(addr),
    });
    expect(problems).to.deep.equal([]);
  });

  it("constructor rejects zero anchorer", async function () {
    const factory = await hre.ethers.getContractFactory("ActivityAnchor");
    await expect(
      factory.deploy(hre.ethers.ZeroAddress)
    ).to.be.revertedWith("anchorer zero");
  });

  it("only the anchorer can anchor; deployer/admin cannot", async function () {
    const [deployer, service] = await hre.ethers.getSigners();
    const factory = await hre.ethers.getContractFactory("ActivityAnchor");
    const anchor = await factory.deploy(service.address);
    await anchor.waitForDeployment();

    const agentId = hre.ethers.keccak256(
      hre.ethers.toUtf8Bytes("deployment-test-agent")
    );
    const recordHash = "0x" + "ab".repeat(32);
    const prevHash = "0x" + "00".repeat(32);

    await expect(
      anchor.connect(deployer).anchorActivity(agentId, recordHash, prevHash)
    ).to.be.revertedWithCustomError(anchor, "NotAnchorer");

    await expect(
      anchor.connect(service).anchorActivity(agentId, recordHash, prevHash)
    ).to.emit(anchor, "ActivityAnchored");
    expect(await anchor.getLastAnchor(agentId)).to.equal(recordHash);
    expect(await anchor.verifyChain(agentId, recordHash)).to.equal(true);
  });

  it("deployment record captures real local deployment data", async function () {
    const [deployer, service] = await hre.ethers.getSigners();
    const factory = await hre.ethers.getContractFactory("ActivityAnchor");
    const anchor = await factory.deploy(service.address);
    const tx = anchor.deploymentTransaction();
    const receipt = await tx.wait();
    await anchor.waitForDeployment();
    const artifact = await hre.artifacts.readArtifact("ActivityAnchor");

    const record = buildDeploymentRecord({
      network: "hardhat",
      chainId: 31337n,
      deployer: deployer.address,
      serviceWallet: service.address,
      contracts: { ActivityAnchor: await anchor.getAddress() },
      transactions: {
        ActivityAnchor: {
          hash: tx.hash,
          blockNumber: receipt.blockNumber,
          status: receipt.status,
        },
      },
      activityAnchorAbi: artifact.abi,
    });
    expect(record.chainId).to.equal("31337");
    expect(record.transactions.ActivityAnchor.hash).to.equal(tx.hash);
    expect(record.abi.ActivityAnchor.length).to.be.greaterThan(0);
  });
});
