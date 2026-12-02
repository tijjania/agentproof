// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title AgentProof Reputation
/// @notice On-chain reputation scores for agents, updated only by the
///         authorized oracle (the AgentProof backend service account).
/// @dev Scores are clamped to 0-100. The backend computes the score with the
///      deterministic formula in API_CONTRACT.md and mirrors it on-chain.
contract Reputation {
    address public oracle;
    address public admin;

    mapping(bytes32 => uint256) private scores;
    mapping(bytes32 => uint256) private lastUpdated;

    event ScoreUpdated(bytes32 indexed agentId, uint256 oldScore, uint256 newScore, uint256 timestamp);
    event OracleChanged(address indexed oldOracle, address indexed newOracle);

    error NotOracle(address caller);
    error NotAdmin(address caller);
    error ScoreOutOfRange(uint256 score);

    modifier onlyOracle() {
        if (msg.sender != oracle) revert NotOracle(msg.sender);
        _;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin(msg.sender);
        _;
    }

    constructor(address _oracle) {
        require(_oracle != address(0), "oracle zero");
        oracle = _oracle;
        admin = msg.sender;
    }

    function setOracle(address _oracle) external onlyAdmin {
        require(_oracle != address(0), "oracle zero");
        address oldOracle = oracle;
        oracle = _oracle;
        emit OracleChanged(oldOracle, _oracle);
    }

    /// @notice Update an agent's score. Reverts if score > 100 (clamp is
    ///         enforced on-chain; callers should clamp off-chain first).
    function updateScore(bytes32 agentId, uint256 score) external onlyOracle {
        if (score > 100) revert ScoreOutOfRange(score);
        uint256 oldScore = scores[agentId];
        scores[agentId] = score;
        lastUpdated[agentId] = block.timestamp;
        emit ScoreUpdated(agentId, oldScore, score, block.timestamp);
    }

    /// @notice Update with clamping: values above 100 are stored as 100,
    ///         values below 0 are impossible for uint256. Convenience for
    ///         callers that pass a raw computed score.
    function updateScoreClamped(bytes32 agentId, uint256 score) external onlyOracle {
        uint256 clamped = score > 100 ? 100 : score;
        uint256 oldScore = scores[agentId];
        scores[agentId] = clamped;
        lastUpdated[agentId] = block.timestamp;
        emit ScoreUpdated(agentId, oldScore, clamped, block.timestamp);
    }

    function getScore(bytes32 agentId) external view returns (uint256) {
        return scores[agentId];
    }

    function getLastUpdated(bytes32 agentId) external view returns (uint256) {
        return lastUpdated[agentId];
    }
}
