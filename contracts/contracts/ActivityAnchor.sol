// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title AgentProof ActivityAnchor
/// @notice Tamper-evident on-chain anchoring of agent activity records.
/// @dev Each anchor links to the previous anchor for the same agent.
///      Only the configured backend anchorer may submit anchors.
contract ActivityAnchor {
    address public anchorer;
    address public admin;

    mapping(bytes32 => bytes32) private lastAnchor;
    mapping(bytes32 => uint256) private anchorCounts;

    // Global duplicate protection.
    mapping(bytes32 => bool) public anchored;

    // Agent-specific historical record membership.
    mapping(bytes32 => mapping(bytes32 => bool)) private agentRecords;

    event ActivityAnchored(
        bytes32 indexed agentId,
        bytes32 indexed recordHash,
        bytes32 prevHash,
        uint256 indexed blockNumber,
        uint256 timestamp
    );

    error NotAnchorer(address caller);
    error NotAdmin(address caller);
    error InvalidPrevHash(bytes32 agentId, bytes32 expected, bytes32 provided);
    error AlreadyAnchored(bytes32 recordHash);
    error EmptyBatch();

    modifier onlyAnchorer() {
        if (msg.sender != anchorer) revert NotAnchorer(msg.sender);
        _;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin(msg.sender);
        _;
    }

    constructor(address _anchorer) {
        require(_anchorer != address(0), "anchorer zero");
        anchorer = _anchorer;
        admin = msg.sender;
    }

    function setAnchorer(address _anchorer) external onlyAdmin {
        require(_anchorer != address(0), "anchorer zero");
        anchorer = _anchorer;
    }

    function anchorActivity(
        bytes32 agentId,
        bytes32 recordHash,
        bytes32 prevHash
    ) external onlyAnchorer {
        _anchor(agentId, recordHash, prevHash);
    }

    function batchAnchor(
        bytes32 agentId,
        bytes32[] calldata recordHashes,
        bytes32[] calldata prevHashes
    ) external onlyAnchorer {
        if (recordHashes.length == 0) revert EmptyBatch();
        require(recordHashes.length == prevHashes.length, "length mismatch");

        for (uint256 i = 0; i < recordHashes.length; i++) {
            _anchor(agentId, recordHashes[i], prevHashes[i]);
        }
    }

    function _anchor(
        bytes32 agentId,
        bytes32 recordHash,
        bytes32 prevHash
    ) internal {
        if (anchored[recordHash]) revert AlreadyAnchored(recordHash);

        bytes32 expected = lastAnchor[agentId];
        if (prevHash != expected) {
            revert InvalidPrevHash(agentId, expected, prevHash);
        }

        lastAnchor[agentId] = recordHash;
        anchorCounts[agentId] += 1;
        anchored[recordHash] = true;
        agentRecords[agentId][recordHash] = true;

        emit ActivityAnchored(
            agentId,
            recordHash,
            prevHash,
            block.number,
            block.timestamp
        );
    }

    /// @notice Returns true only if this record was anchored for this agent.
    /// @dev Historical records remain verifiable after newer anchors are added.
    ///      Full chain integrity still requires replaying the emitted events.
    function verifyChain(
        bytes32 agentId,
        bytes32 recordHash
    ) external view returns (bool) {
        return agentRecords[agentId][recordHash];
    }

    function getLastAnchor(bytes32 agentId) external view returns (bytes32) {
        return lastAnchor[agentId];
    }

    function getAnchorCount(bytes32 agentId) external view returns (uint256) {
        return anchorCounts[agentId];
    }
}
