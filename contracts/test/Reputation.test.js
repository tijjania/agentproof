const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Reputation", function () {
  let reputation, deployer, other;
  const agentId = ethers.keccak256(ethers.toUtf8Bytes("agent-uuid-1"));

  beforeEach(async function () {
    [deployer, other] = await ethers.getSigners();
    const Reputation = await ethers.getContractFactory("Reputation");
    reputation = await Reputation.deploy(deployer.address);
  });

  it("starts at score 0 and updates via oracle", async function () {
    expect(await reputation.getScore(agentId)).to.equal(0);
    await expect(reputation.updateScore(agentId, 72))
      .to.emit(reputation, "ScoreUpdated");
    expect(await reputation.getScore(agentId)).to.equal(72);
  });

  it("reverts when score > 100 via updateScore", async function () {
    await expect(reputation.updateScore(agentId, 101))
      .to.be.revertedWithCustomError(reputation, "ScoreOutOfRange");
  });

  it("clamps scores > 100 to 100 via updateScoreClamped", async function () {
    await reputation.updateScoreClamped(agentId, 150);
    expect(await reputation.getScore(agentId)).to.equal(100);
    await reputation.updateScoreClamped(agentId, 0);
    expect(await reputation.getScore(agentId)).to.equal(0);
  });

  it("only the oracle can update scores", async function () {
    await expect(reputation.connect(other).updateScore(agentId, 50))
      .to.be.revertedWithCustomError(reputation, "NotOracle");
    await expect(reputation.connect(other).updateScoreClamped(agentId, 50))
      .to.be.revertedWithCustomError(reputation, "NotOracle");
  });

  it("only admin can change the oracle", async function () {
    await expect(reputation.connect(other).setOracle(other.address))
      .to.be.revertedWithCustomError(reputation, "NotAdmin");
    await expect(reputation.setOracle(other.address))
      .to.emit(reputation, "OracleChanged")
      .withArgs(deployer.address, other.address);
    expect(await reputation.oracle()).to.equal(other.address);
  });
});
