// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice Emits the same VoteCast event as OpenZeppelin's Governor, so the demo task
///         ("vote on the proposal") is verified exactly as it would be on a real DAO.
contract MockGovernor {
    event VoteCast(address indexed voter, uint256 proposalId, uint8 support, uint256 weight, string reason);
    event ProposalCreated(uint256 proposalId, string description);

    uint256 public proposalCount;
    mapping(uint256 => mapping(address => bool)) public hasVoted;

    function propose(string calldata description) external returns (uint256 id) {
        id = ++proposalCount;
        emit ProposalCreated(id, description);
    }

    function castVote(uint256 proposalId, uint8 support) external {
        require(proposalId != 0 && proposalId <= proposalCount, "no proposal");
        require(!hasVoted[proposalId][msg.sender], "voted");
        hasVoted[proposalId][msg.sender] = true;
        emit VoteCast(msg.sender, proposalId, support, 1, "");
    }
}
