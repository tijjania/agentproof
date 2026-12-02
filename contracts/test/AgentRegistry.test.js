const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("AgentRegistry", function () {
  let registry, admin, owner, other;
  const agentId = ethers.keccak256(ethers.toUtf8Bytes("agent-uuid-1"));

  beforeEach(async function () {
    [admin, owner, other] = await ethers.getSigners();
    const Registry = await ethers.getContractFactory("AgentRegistry");
    registry = await Registry.deploy();
  });

  it("registers an agent and emits AgentRegistered", async function () {
    await expect(registry.registerAgent(agentId, owner.address, "Sentinel", "ipfs://meta"))
      .to.emit(registry, "AgentRegistered")
      .withArgs(agentId, owner.address, "Sentinel");
    const agent = await registry.getAgent(agentId);
    expect(agent.owner).to.equal(owner.address);
    expect(agent.name).to.equal("Sentinel");
    expect(agent.suspended).to.equal(false);
    expect(await registry.exists(agentId)).to.equal(true);
  });

  it("reverts on duplicate agentId registration", async function () {
    await registry.registerAgent(agentId, owner.address, "Sentinel", "");
    await expect(
      registry.registerAgent(agentId, other.address, "Copy", "")
    ).to.be.revertedWithCustomError(registry, "AgentAlreadyExists");
  });

  it("only admin can register", async function () {
    await expect(
      registry.connect(other).registerAgent(agentId, owner.address, "X", "")
    ).to.be.revertedWithCustomError(registry, "NotAdmin");
  });

  it("verifies ownership via EIP-191 signature", async function () {
    await registry.registerAgent(agentId, owner.address, "Sentinel", "");
    const challenge = ethers.keccak256(ethers.toUtf8Bytes("agent-uuid-1:nonce-42"));
    const sig = await owner.signMessage(ethers.getBytes(challenge));
    const { v, r, s } = ethers.Signature.from(sig);
    await expect(registry.verifyOwnership(agentId, challenge, v, r, s))
      .to.emit(registry, "OwnershipVerified");
    const agent = await registry.getAgent(agentId);
    expect(agent.verifiedAt).to.be.gt(0);
  });

  it("rejects ownership verification from a non-owner signer", async function () {
    await registry.registerAgent(agentId, owner.address, "Sentinel", "");
    const challenge = ethers.keccak256(ethers.toUtf8Bytes("agent-uuid-1:nonce-42"));
    const sig = await other.signMessage(ethers.getBytes(challenge));
    const { v, r, s } = ethers.Signature.from(sig);
    await expect(registry.verifyOwnership(agentId, challenge, v, r, s))
      .to.be.revertedWith("signer != owner");
  });

  it("suspends and reactivates (owner only)", async function () {
    await registry.registerAgent(agentId, owner.address, "Sentinel", "");
    await expect(registry.connect(other).suspendAgent(agentId))
      .to.be.revertedWithCustomError(registry, "NotAgentOwner");
    await expect(registry.connect(owner).suspendAgent(agentId))
      .to.emit(registry, "AgentSuspended");
    await expect(registry.connect(owner).suspendAgent(agentId))
      .to.be.revertedWithCustomError(registry, "AlreadySuspended");
    await expect(registry.connect(owner).reactivateAgent(agentId))
      .to.emit(registry, "AgentReactivated");
  });

  it("sets multi-owner config with threshold validation", async function () {
    await registry.registerAgent(agentId, owner.address, "Sentinel", "");
    await expect(
      registry.connect(owner).setMultiOwner(agentId, [owner.address, other.address], 3)
    ).to.be.revertedWithCustomError(registry, "InvalidThreshold");
    await expect(
      registry.connect(owner).setMultiOwner(agentId, [owner.address, other.address], 2)
    ).to.emit(registry, "MultiOwnerSet");
    const [owners, threshold] = await registry.getMultiOwner(agentId);
    expect(owners).to.deep.equal([owner.address, other.address]);
    expect(threshold).to.equal(2);
    expect(await registry.isOwner(agentId, other.address)).to.equal(true);
  });
});
