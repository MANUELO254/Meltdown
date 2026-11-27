// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {MeltVault} from "./MeltVault.sol";

/// @title PactDeclarations
/// @notice The words of a write-your-own duel or signer bond, and the referee who judges it.
///
///         The pact's creator writes one goal for everyone ("finish chapter 3", "submit the
///         report") and names a referee who is not in the pact. Each member's task is
///         ProofOfDone's Done(member, referee, fingerprint), where the fingerprint covers that
///         member's address, these exact words and a salt. So the referee confirms members one
///         by one, a confirmation for one member can't close another's commitment, and the words
///         can't change once declared.
///
///         Why a neutral referee: in a duel or a bond, a member who confirms someone else's
///         completion gives away their own share of the melt, so members can't fairly judge
///         each other. This contract refuses a referee who is a member.
///
///         Display only: the vault never reads this, and Reactive already watches ProofOfDone.
contract PactDeclarations {
    struct Declaration {
        address creator;
        address referee;
        bytes32 salt;
        uint64 declaredAt;
        string text;
    }

    uint256 public constant MAX_TEXT = 280;

    MeltVault public immutable vault;

    mapping(uint256 => Declaration) internal _byPact;
    mapping(address => uint256[]) internal _refereeing;

    event PactDeclared(uint256 indexed pactId, address indexed creator, address indexed referee, string text);

    error NotYourPact();
    error AlreadyDeclared();
    error BadReferee();
    error BadText();

    constructor(MeltVault vault_) {
        vault = vault_;
    }

    /// @notice A member's fingerprint. Same formula as Declarations.taskRef, so one app helper
    ///         serves solo pledges and pacts alike.
    function taskRef(address member, string memory text, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(member, keccak256(bytes(text)), salt));
    }

    function memberTaskRef(uint256 pactId, address member) external view returns (bytes32) {
        Declaration storage d = _byPact[pactId];
        return taskRef(member, d.text, d.salt);
    }

    /// @notice Attach the goal and the referee to a pact you created. Once, forever.
    function declare(uint256 pactId, address referee, bytes32 salt, string calldata text) external {
        (MeltVault.Pact memory p, address[] memory members,) = vault.pact(pactId);
        if (p.creator != msg.sender) revert NotYourPact();
        if (_byPact[pactId].creator != address(0)) revert AlreadyDeclared();
        if (referee == address(0)) revert BadReferee();
        for (uint256 i; i < members.length; ++i) {
            if (members[i] == referee) revert BadReferee();
        }
        uint256 len = bytes(text).length;
        if (len == 0 || len > MAX_TEXT) revert BadText();

        _byPact[pactId] = Declaration(msg.sender, referee, salt, uint64(block.timestamp), text);
        _refereeing[referee].push(pactId);
        emit PactDeclared(pactId, msg.sender, referee, text);
    }

    function declarationOf(uint256 pactId) external view returns (Declaration memory) {
        return _byPact[pactId];
    }

    /// @notice Pact ids this address referees, oldest first.
    function refereeing(address referee) external view returns (uint256[] memory) {
        return _refereeing[referee];
    }
}
