const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ActivityAnchor", function () {
  let anchor, deployer, other;

  const agentId = ethers.keccak256(ethers.toUtf8Bytes("agent-uuid-1"));
  const otherAgentId = ethers.keccak256(ethers.toUtf8Bytes("agent-uuid-2"));

  const ZERO = "0x" + "00".repeat(32);

  const h1 = ethers.keccak256(ethers.toUtf8Bytes("record-1"));
  const h2 = ethers.keccak256(ethers.toUtf8Bytes("record-2"));
  const h3 = ethers.keccak256(ethers.toUtf8Bytes("record-3"));

  beforeEach(async function () {
    [deployer, other] = await ethers.getSigners();

    const Anchor = await ethers.getContractFactory("ActivityAnchor");
    anchor = await Anchor.deploy(deployer.address);
  });

  it("anchors the first record with prevHash zero and emits ActivityAnchored", async function () {
    await expect(anchor.anchorActivity(agentId, h1, ZERO))
      .to.emit(anchor, "ActivityAnchored");

    expect(await anchor.getAnchorCount(agentId)).to.equal(1);
    expect(await anchor.getLastAnchor(agentId)).to.equal(h1);
    expect(await anchor.anchored(h1)).to.equal(true);
  });

  it("enforces hash-chain continuity: wrong prevHash reverts", async function () {
    await anchor.anchorActivity(agentId, h1, ZERO);

    await expect(anchor.anchorActivity(agentId, h2, ZERO))
      .to.be.revertedWithCustomError(anchor, "InvalidPrevHash");

    await anchor.anchorActivity(agentId, h2, h1);

    expect(await anchor.getAnchorCount(agentId)).to.equal(2);
  });

  it("reverts on duplicate recordHash anchor", async function () {
    await anchor.anchorActivity(agentId, h1, ZERO);

    await expect(anchor.anchorActivity(agentId, h1, h1))
      .to.be.revertedWithCustomError(anchor, "AlreadyAnchored");
  });

  it("only the anchorer can anchor", async function () {
    await expect(
      anchor.connect(other).anchorActivity(agentId, h1, ZERO)
    ).to.be.revertedWithCustomError(anchor, "NotAnchorer");
  });

  it("batchAnchor anchors a chain in order", async function () {
    await anchor.batchAnchor(agentId, [h1, h2, h3], [ZERO, h1, h2]);

    expect(await anchor.getAnchorCount(agentId)).to.equal(3);
    expect(await anchor.getLastAnchor(agentId)).to.equal(h3);
  });

  it("batchAnchor reverts on length mismatch / empty batch", async function () {
    await expect(anchor.batchAnchor(agentId, [h1], [ZERO, h1]))
      .to.be.revertedWith("length mismatch");

    await expect(anchor.batchAnchor(agentId, [], []))
      .to.be.revertedWithCustomError(anchor, "EmptyBatch");
  });

  it("verifies an anchored record for its own agent", async function () {
    expect(await anchor.verifyChain(agentId, h1)).to.equal(false);

    await anchor.anchorActivity(agentId, h1, ZERO);

    expect(await anchor.verifyChain(agentId, h1)).to.equal(true);
    expect(await anchor.verifyChain(agentId, h2)).to.equal(false);
  });

  it("continues to verify historical records after newer anchors", async function () {
    await anchor.anchorActivity(agentId, h1, ZERO);
    await anchor.anchorActivity(agentId, h2, h1);
    await anchor.anchorActivity(agentId, h3, h2);

    expect(await anchor.verifyChain(agentId, h1)).to.equal(true);
    expect(await anchor.verifyChain(agentId, h2)).to.equal(true);
    expect(await anchor.verifyChain(agentId, h3)).to.equal(true);
  });

  it("does not allow another agent to verify someone else's record", async function () {
    await anchor.anchorActivity(agentId, h1, ZERO);

    expect(await anchor.verifyChain(agentId, h1)).to.equal(true);
    expect(await anchor.verifyChain(otherAgentId, h1)).to.equal(false);
  });

  it("allows separate agents to maintain independent chains", async function () {
    await anchor.anchorActivity(agentId, h1, ZERO);
    await anchor.anchorActivity(otherAgentId, h2, ZERO);

    expect(await anchor.verifyChain(agentId, h1)).to.equal(true);
    expect(await anchor.verifyChain(otherAgentId, h2)).to.equal(true);

    expect(await anchor.verifyChain(agentId, h2)).to.equal(false);
    expect(await anchor.verifyChain(otherAgentId, h1)).to.equal(false);
  });
});
