// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title AgentProof AgentRegistry
/// @notice On-chain identity registry for autonomous AI agents on the
///         Meta Earth Rollup (EVM-compatible JSON-RPC execution layer).
/// @dev Agent IDs are bytes32 (keccak256 of the off-chain UUID). Ownership is
///      proven by an EIP-191 signature over a challenge message. No private
///      keys are ever stored on-chain.
contract AgentRegistry {
    struct Agent {
        address owner;
        string name;
        string metadataURI;
        bool suspended;
        bool revoked;
        uint256 registeredAt;
        uint256 verifiedAt;
    }

    struct MultiOwner {
        address[] owners;
        uint256 threshold;
    }

    address public admin;
    mapping(bytes32 => Agent) private agents;
    mapping(bytes32 => MultiOwner) private multiOwners;
    mapping(bytes32 => bool) public exists;

    event AgentRegistered(bytes32 indexed agentId, address indexed owner, string name);
    event AgentSuspended(bytes32 indexed agentId, address indexed by);
    event AgentReactivated(bytes32 indexed agentId, address indexed by);
    event AgentRevoked(bytes32 indexed agentId, address indexed by);
    event OwnershipVerified(bytes32 indexed agentId, address indexed signer, uint256 verifiedAt);
    event MultiOwnerSet(bytes32 indexed agentId, address[] owners, uint256 threshold);

    error AgentAlreadyExists(bytes32 agentId);
    error AgentNotFound(bytes32 agentId);
    error NotAgentOwner(bytes32 agentId, address caller);
    error NotAdmin(address caller);
    error InvalidThreshold(uint256 threshold, uint256 ownerCount);
    error AlreadySuspended(bytes32 agentId);
    error NotSuspended(bytes32 agentId);
    error AlreadyRevoked(bytes32 agentId);

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin(msg.sender);
        _;
    }

    modifier onlyAgentOwner(bytes32 agentId) {
        if (!exists[agentId]) revert AgentNotFound(agentId);
        if (agents[agentId].owner != msg.sender) revert NotAgentOwner(agentId, msg.sender);
        _;
    }

    constructor() {
        admin = msg.sender;
    }

    /// @notice Register a new agent. Reverts if the agentId already exists.
    function registerAgent(
        bytes32 agentId,
        address owner,
        string calldata name,
        string calldata metadataURI
    ) external onlyAdmin {
        if (exists[agentId]) revert AgentAlreadyExists(agentId);
        require(owner != address(0), "owner zero");
        require(bytes(name).length > 0, "name empty");

        agents[agentId] = Agent({
            owner: owner,
            name: name,
            metadataURI: metadataURI,
            suspended: false,
            revoked: false,
            registeredAt: block.timestamp,
            verifiedAt: 0
        });
        exists[agentId] = true;
        emit AgentRegistered(agentId, owner, name);
    }

    /// @notice Verify ownership: the agent wallet must have signed the
    ///         challenge `keccak256(abi.encodePacked(agentId, nonce))` with
    ///         an EIP-191 prefix. `nonce` is supplied off-chain by the backend.
    function verifyOwnership(
        bytes32 agentId,
        bytes32 challengeHash,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        if (!exists[agentId]) revert AgentNotFound(agentId);
        // EIP-191: "\x19Ethereum Signed Message:\n32" + hash
        bytes32 ethSignedHash = keccak256(
            abi.encodePacked("\x19Ethereum Signed Message:\n32", challengeHash)
        );
        address signer = ecrecover(ethSignedHash, v, r, s);
        require(signer == agents[agentId].owner, "signer != owner");
        agents[agentId].verifiedAt = block.timestamp;
        emit OwnershipVerified(agentId, signer, block.timestamp);
    }

    /// @notice Pure helper: recover the signer of an EIP-191 signed hash.
    function recoverSigner(bytes32 challengeHash, uint8 v, bytes32 r, bytes32 s)
        external
        pure
        returns (address)
    {
        bytes32 ethSignedHash = keccak256(
            abi.encodePacked("\x19Ethereum Signed Message:\n32", challengeHash)
        );
        return ecrecover(ethSignedHash, v, r, s);
    }

    function suspendAgent(bytes32 agentId) external onlyAgentOwner(agentId) {
        if (agents[agentId].revoked) revert AlreadyRevoked(agentId);
        if (agents[agentId].suspended) revert AlreadySuspended(agentId);
        agents[agentId].suspended = true;
        emit AgentSuspended(agentId, msg.sender);
    }

    function reactivateAgent(bytes32 agentId) external onlyAgentOwner(agentId) {
        if (agents[agentId].revoked) revert AlreadyRevoked(agentId);
        if (!agents[agentId].suspended) revert NotSuspended(agentId);
        agents[agentId].suspended = false;
        emit AgentReactivated(agentId, msg.sender);
    }

    function revokeAgent(bytes32 agentId) external onlyAdmin {
        if (!exists[agentId]) revert AgentNotFound(agentId);
        if (agents[agentId].revoked) revert AlreadyRevoked(agentId);
        agents[agentId].revoked = true;
        emit AgentRevoked(agentId, msg.sender);
    }

    /// @notice Configure multi-owner approval for an agent.
    ///         threshold must be >= 1 and <= owners.length.
    function setMultiOwner(bytes32 agentId, address[] calldata owners, uint256 threshold)
        external
        onlyAgentOwner(agentId)
    {
        if (agents[agentId].revoked) revert AlreadyRevoked(agentId);
        if (owners.length == 0 || threshold == 0 || threshold > owners.length) {
            revert InvalidThreshold(threshold, owners.length);
        }
        multiOwners[agentId] = MultiOwner({owners: owners, threshold: threshold});
        emit MultiOwnerSet(agentId, owners, threshold);
    }

    function getAgent(bytes32 agentId) external view returns (Agent memory) {
        if (!exists[agentId]) revert AgentNotFound(agentId);
        return agents[agentId];
    }

    function getMultiOwner(bytes32 agentId)
        external
        view
        returns (address[] memory owners, uint256 threshold)
    {
        MultiOwner storage m = multiOwners[agentId];
        return (m.owners, m.threshold);
    }

    function isOwner(bytes32 agentId, address account) external view returns (bool) {
        if (!exists[agentId]) return false;
        if (agents[agentId].owner == account) return true;
        address[] storage owners = multiOwners[agentId].owners;
        for (uint256 i = 0; i < owners.length; i++) {
            if (owners[i] == account) return true;
        }
        return false;
    }
}
