// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @title ProofOfDone
/// @notice The escape hatch for off-chain tasks. A referee you named attests that you did it.
///         A task spec puts the doer in topic1 and the referee in topic2, so only that
///         referee's attestation about you can complete your commitment. This path is
///         trusted (it relies on the referee) and the app labels it that way.
contract ProofOfDone {
    event Done(address indexed doer, address indexed referee, bytes32 indexed taskRef);

    error SelfAttest();

    function attest(address doer, bytes32 taskRef) external {
        if (doer == msg.sender) revert SelfAttest();
        emit Done(doer, msg.sender, taskRef);
    }
}
