// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice A tiny multisig for the Signer Bond demo. Each approval emits an event with the
///         transaction id and the signer indexed, which is what a Signer Bond task watches.
///         (A real Safe emits ApproveHash(bytes32 indexed approvedHash, address indexed owner)
///         when a signer approves on-chain, which works the same way.)
contract MockMultisig {
    event Proposed(uint256 indexed txId, address indexed proposer, string description);
    event Approved(uint256 indexed txId, address indexed signer);
    event Executed(uint256 indexed txId);

    address[] public signers;
    mapping(address => bool) public isSigner;
    uint256 public threshold;
    uint256 public txCount;
    mapping(uint256 => uint256) public approvals;
    mapping(uint256 => mapping(address => bool)) public approvedBy;
    mapping(uint256 => bool) public executed;

    constructor(address[] memory signers_, uint256 threshold_) {
        require(threshold_ > 0 && threshold_ <= signers_.length, "threshold");
        for (uint256 i; i < signers_.length; ++i) {
            require(!isSigner[signers_[i]], "dup");
            isSigner[signers_[i]] = true;
            signers.push(signers_[i]);
        }
        threshold = threshold_;
    }

    function propose(string calldata description) external returns (uint256 txId) {
        require(isSigner[msg.sender], "not signer");
        txId = ++txCount;
        emit Proposed(txId, msg.sender, description);
    }

    function approve(uint256 txId) external {
        require(isSigner[msg.sender], "not signer");
        require(txId != 0 && txId <= txCount && !executed[txId], "bad tx");
        require(!approvedBy[txId][msg.sender], "approved");
        approvedBy[txId][msg.sender] = true;
        approvals[txId] += 1;
        emit Approved(txId, msg.sender);
        if (approvals[txId] >= threshold) {
            executed[txId] = true;
            emit Executed(txId);
        }
    }
}
