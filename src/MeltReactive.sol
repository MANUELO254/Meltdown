// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";

/// @title MeltReactive
/// @notice Runs on Reactive (Lasna testnet). It is the clock and the eyes of Meltdown:
///         - a cron subscription drives `onTick` callbacks while commitments are open;
///         - subscriptions to task events on any supported chain are relayed to the vault
///           as `onTaskEvent`, which matches them against open commitments.
/// @dev    Deployment order (Reactive docs): deploy this, deploy MeltVault with this address,
///         then call `setVault` here, then `addSource` for each task event type.
contract MeltReactive is AbstractReactive {
    /// @notice Legacy system address that emits cron events on Reactive.
    address public constant CRON_SOURCE = 0x0000000000000000000000000000000000fffFfF;
    uint64 public constant CALLBACK_GAS = 2_000_000;

    uint256 public constant OPENED_TOPIC = uint256(keccak256("Opened(uint256)"));
    uint256 public constant CLOSED_TOPIC = uint256(keccak256("Closed(uint256)"));

    address public immutable owner;
    uint256 public immutable cronTopic;

    uint256 public vaultChainId;
    address public vault;
    uint256 public openCount;

    mapping(bytes32 => bool) public isSource;

    event VaultSet(uint256 chainId, address vault);
    event SourceAdded(uint256 chainId, address emitter, uint256 topic0);
    event SourceRemoved(uint256 chainId, address emitter, uint256 topic0);
    event TickRelayed(uint256 openCount);
    event TaskRelayed(uint256 chainId, address emitter, uint256 topic0, uint256 txHash);

    error OnlyOwner();
    error VaultAlreadySet();

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    /// @param cronTopic_ topic0 of the cron event to follow (Cron10 for demos, Cron1000 for real use).
    constructor(uint256 cronTopic_) payable {
        owner = msg.sender;
        cronTopic = cronTopic_;
        SYSTEM.subscribe(block.chainid, CRON_SOURCE, cronTopic_, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    // ------------------------------------------------------------------ admin (set-up only)

    /// @notice One-time: point at the vault and follow its Opened/Closed events to know when to tick.
    function setVault(uint256 chainId_, address vault_) external onlyOwner {
        if (vault != address(0)) revert VaultAlreadySet();
        vaultChainId = chainId_;
        vault = vault_;
        SYSTEM.subscribe(chainId_, vault_, OPENED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(chainId_, vault_, CLOSED_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit VaultSet(chainId_, vault_);
    }

    /// @notice Start watching an event type that can prove tasks (e.g. VoteCast on a governor).
    function addSource(uint256 chainId_, address emitter_, uint256 topic0_) external onlyOwner {
        isSource[_sourceKey(chainId_, emitter_, topic0_)] = true;
        SYSTEM.subscribe(chainId_, emitter_, topic0_, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit SourceAdded(chainId_, emitter_, topic0_);
    }

    function removeSource(uint256 chainId_, address emitter_, uint256 topic0_) external onlyOwner {
        isSource[_sourceKey(chainId_, emitter_, topic0_)] = false;
        SYSTEM.unsubscribe(chainId_, emitter_, topic0_, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit SourceRemoved(chainId_, emitter_, topic0_);
    }

    /// @notice Correct the open counter if an Opened/Closed event was ever missed.
    function resync(uint256 openCount_) external onlyOwner {
        openCount = openCount_;
    }

    /// @notice Pays outstanding reactive fees from this contract's REACT balance.
    function coverDebt() external {
        _coverDebt();
    }

    // ------------------------------------------------------------------ reactive entry point

    function react(LogRecord calldata log_) external onlySystem {
        // 1. Clock: tick the vault only while something is open (cron ticks are billed regardless).
        if (log_.contractAddress == CRON_SOURCE && log_.topic0 == cronTopic) {
            if (vault != address(0) && openCount > 0) {
                _callback(abi.encodeWithSignature("onTick(address)", address(0)));
                emit TickRelayed(openCount);
            }
            return;
        }

        // 2. Bookkeeping: count open commitments from the vault's own events.
        if (log_.chainId == vaultChainId && log_.contractAddress == vault) {
            if (log_.topic0 == OPENED_TOPIC) {
                openCount += 1;
            } else if (log_.topic0 == CLOSED_TOPIC && openCount > 0) {
                openCount -= 1;
            }
            return;
        }

        // 3. Eyes: relay task events. The vault decides whether they complete anything.
        if (vault != address(0) && isSource[_sourceKey(log_.chainId, log_.contractAddress, log_.topic0)]) {
            _callback(
                abi.encodeWithSignature(
                    "onTaskEvent(address,uint256,address,uint256,uint256,uint256,uint256)",
                    address(0), // replaced by the proxy with this contract's address
                    log_.chainId,
                    log_.contractAddress,
                    log_.topic0,
                    log_.topic1,
                    log_.topic2,
                    log_.topic3
                )
            );
            emit TaskRelayed(log_.chainId, log_.contractAddress, log_.topic0, log_.txHash);
        }
    }

    // ------------------------------------------------------------------ internals

    function _callback(bytes memory payload) internal {
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: vaultChainId,
                recipient: vault,
                gasLimit: CALLBACK_GAS,
                payload: payload
            })
        );
    }

    function _sourceKey(uint256 chainId_, address emitter_, uint256 topic0_) internal pure returns (bytes32) {
        return keccak256(abi.encode(chainId_, emitter_, topic0_));
    }
}
