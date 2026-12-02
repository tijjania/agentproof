// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title AgentProof ActivityAnchor
/// @notice Tamper-evident on-chain anchoring of agent activity records.
/// @dev Each anchor links to the previous anchor for the same agent via
///      prevHash, forming a per-agent hash chain. A recordHash is
///      keccak256(prevHash || payloadHash || timestamp) off-chain; the
///      contract enforces chain continuity. Only the backend anchorer
///      (set at deploy) may anchor.
contract ActivityAnchor {
    address public anchorer;
    address public admin;

    mapping(bytes32 => bytes32) private lastAnchor; // agentId => last recordHash
    mapping(bytes32 => uint256) private anchorCounts; // agentId => count
    mapping(bytes32 => bool) public anchored; // recordHash => anchored?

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

    /// @notice Anchor one activity record. prevHash must equal the agent's
    ///         last anchored recordHash (bytes32(0) for the first anchor).
    function anchorActivity(bytes32 agentId, bytes32 recordHash, bytes32 prevHash)
        external
        onlyAnchorer
    {
        _anchor(agentId, recordHash, prevHash);
    }

    /// @notice Anchor a batch of records for one agent, in chain order.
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

    function _anchor(bytes32 agentId, bytes32 recordHash, bytes32 prevHash) internal {
        if (anchored[recordHash]) revert AlreadyAnchored(recordHash);
        bytes32 expected = lastAnchor[agentId];
        if (prevHash != expected) revert InvalidPrevHash(agentId, expected, prevHash);
        lastAnchor[agentId] = recordHash;
        anchorCounts[agentId] += 1;
        anchored[recordHash] = true;
        emit ActivityAnchored(agentId, recordHash, prevHash, block.number, block.timestamp);
    }

    /// @notice Verify a record belongs to the agent's chain tip (or is anchored at all).
    /// @dev Full chain verification is done off-chain by replaying anchors
    ///      from events; this view confirms anchoring + tip membership.
    function verifyChain(bytes32 agentId, bytes32 recordHash) external view returns (bool) {
        if (!anchored[recordHash]) return false;
        return lastAnchor[agentId] == recordHash || anchored[recordHash];
    }

    function getLastAnchor(bytes32 agentId) external view returns (bytes32) {
        return lastAnchor[agentId];
    }

    function getAnchorCount(bytes32 agentId) external view returns (uint256) {
        return anchorCounts[agentId];
    }
}
