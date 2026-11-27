// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

interface IVaultOwnerOf {
    /// Only the first return value (owner) is read; the rest of the tuple is ignored.
    function commitments(uint256 id) external view returns (address owner);
}

/// @title Declarations
/// @notice The words of a free-text pledge, and who watches it.
///
///         A pledge like "finish chapter 3" can't be proven on-chain, so the doer names a
///         watcher. Their commitment's task is ProofOfDone's Done(doer, watcher, taskRef),
///         where taskRef is a fingerprint of these exact words. Only that watcher's
///         confirmation of those words can complete it; the doer can't confirm their own
///         (ProofOfDone forbids it) and can't change the words afterwards (this contract
///         stores them once).
///
///         Display only: the vault never reads this contract, and Reactive doesn't watch it.
///         If a doer stored words that don't match their task, the watcher would confirm the
///         wrong fingerprint and the pledge would melt, so lying here only hurts the liar.
contract Declarations {
    struct Declaration {
        address doer;
        address watcher;
        bytes32 taskRef;
        bytes32 salt;
        uint64 declaredAt;
        string text;
    }

    uint256 public constant MAX_TEXT = 280;

    IVaultOwnerOf public immutable vault;

    mapping(uint256 => Declaration) internal _byCommitment;
    mapping(address => uint256[]) internal _watching;

    event Declared(uint256 indexed commitmentId, address indexed doer, address indexed watcher, bytes32 taskRef, string text);

    error NotYourCommitment();
    error AlreadyDeclared();
    error BadWatcher();
    error BadText();

    constructor(address vault_) {
        vault = IVaultOwnerOf(vault_);
    }

    /// @notice The fingerprint a commitment's task must carry in topic3.
    /// @dev The salt makes the same words in two pledges produce two different fingerprints,
    ///      so one confirmation can never close a different pledge.
    function taskRef(address doer, string calldata text, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(doer, keccak256(bytes(text)), salt));
    }

    /// @notice Attach the words and the watcher to a commitment you own. Once, forever.
    function declare(uint256 commitmentId, address watcher, bytes32 salt, string calldata text) external {
        if (vault.commitments(commitmentId) != msg.sender) revert NotYourCommitment();
        if (_byCommitment[commitmentId].doer != address(0)) revert AlreadyDeclared();
        if (watcher == address(0) || watcher == msg.sender) revert BadWatcher();
        uint256 len = bytes(text).length;
        if (len == 0 || len > MAX_TEXT) revert BadText();

        bytes32 ref = taskRef(msg.sender, text, salt);
        _byCommitment[commitmentId] = Declaration(msg.sender, watcher, ref, salt, uint64(block.timestamp), text);
        _watching[watcher].push(commitmentId);
        emit Declared(commitmentId, msg.sender, watcher, ref, text);
    }

    function declarationOf(uint256 commitmentId) external view returns (Declaration memory) {
        return _byCommitment[commitmentId];
    }

    /// @notice Commitment ids this address has been asked to watch, oldest first.
    function watching(address watcher) external view returns (uint256[] memory) {
        return _watching[watcher];
    }
}
