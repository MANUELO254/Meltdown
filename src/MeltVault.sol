// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {MeltMath} from "./MeltMath.sol";

interface IERC20Min {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title MeltVault
/// @notice Holds stakes against tasks. After the deadline a stake melts every period until the
///         task's own on-chain event is seen by the Reactive contract and relayed here.
/// @dev    Deployed on the destination chain (Base Sepolia for the demo). It has no admin:
///         only the Reactive callback proxy, carrying the authorised reactive contract's
///         address, can mark tasks done. Melting is permissionless and time-based.
contract MeltVault is AbstractCallback {
    // ------------------------------------------------------------------ constants

    /// @notice Wildcard for a topic position in a task spec (same value as REACTIVE_IGNORE).
    uint256 public constant ANY = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    uint256 public constant MAX_MILESTONES = 5;
    uint256 public constant MAX_PACT_SIZE = 10;
    uint256 public constant MAX_REFS_PER_KEY = 32;
    uint256 public constant MAX_SETTLE_PER_TICK = 25;
    uint32 public constant MIN_PERIOD = 60;

    // ------------------------------------------------------------------ types

    enum Status { None, Open, Done, Expired, Cancelled }
    enum PactStatus { None, Forming, Active, Finished, Cancelled }

    /// @notice Shared economic terms of a commitment or a pact.
    struct Terms {
        address token;
        uint128 stake;
        uint16 rateBps;     // melt per period, basis points of stake
        uint16 capBps;      // maximum share that can melt
        uint32 period;      // seconds per bleed period
        uint64 deadline;    // unix time
        uint32 grace;       // seconds after deadline before melting starts
        uint32 expiryDelay; // seconds after deadline when the commitment closes as failed
    }

    /// @notice The on-chain event that proves a task. One of topic1..3 must be the owner's address.
    struct TaskSpec {
        uint256 chainId;
        address emitter;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
    }

    struct Commitment {
        address owner;
        Status status;
        uint8 milestonesTotal;
        uint8 milestonesHit;
        uint8 milestoneMask;
        address token;
        address sink;       // solo only; pact members melt into the pact
        uint64 pactId;      // 0 = solo
        uint64 bleedStart;
        uint64 expiry;
        uint64 cpTime;
        uint64 closedAt;
        uint128 stake;
        uint128 meltedPaid; // melt already moved to sink/pot/winners
        uint128 cpMelted;
        uint32 period;
        uint16 rateBps;
        uint16 capBps;
    }

    struct Pact {
        address creator;
        address cause;      // receives the pot if nobody finishes
        PactStatus status;
        uint8 size;
        uint8 joined;
        uint8 doneCount;
        uint8 closedCount;
        uint128 pot;
        Terms terms;
    }

    struct Ref {
        uint64 id;
        uint8 slot; // 0 = the task itself, 1..5 = milestone index + 1
    }

    // ------------------------------------------------------------------ storage

    uint256 public nextId;
    uint256 public nextPactId;
    mapping(uint256 => Commitment) public commitments;
    mapping(uint256 => Pact) internal _pacts;
    mapping(uint256 => address[]) internal _pactMembers;
    mapping(uint256 => uint256[]) internal _pactCommitmentIds;
    mapping(uint256 => TaskSpec[]) internal _pactTasks;

    mapping(bytes32 => Ref[]) internal _keyRefs;

    uint256[] internal _openIds;
    mapping(uint256 => uint256) internal _openIdx; // id => index + 1
    uint256 public tickCursor;

    /// @notice Pull-payment balances: token => account => amount.
    mapping(address => mapping(address => uint256)) public claimable;

    uint256 private _lock = 1;

    // ------------------------------------------------------------------ events

    /// @dev Opened/Closed carry only the id so the reactive contract can count open commitments cheaply.
    event Opened(uint256 indexed id);
    event Closed(uint256 indexed id);

    event CommitmentCreated(uint256 indexed id, address indexed owner, uint256 indexed pactId, address token, uint256 stake, uint64 deadline);
    event Melted(uint256 indexed id, uint256 amount);
    event MilestoneHit(uint256 indexed id, uint8 index, uint16 newRateBps);
    event Completed(uint256 indexed id, uint256 refund, uint256 totalMelted);
    event Expired(uint256 indexed id, uint256 refund, uint256 totalMelted);
    event Cancelled(uint256 indexed id, uint256 refund);
    event PactCreated(uint256 indexed pactId, address indexed creator, uint8 size, address cause);
    event PactJoined(uint256 indexed pactId, address indexed member, uint256 commitmentId);
    event PactActive(uint256 indexed pactId);
    event PactPotPaid(uint256 indexed pactId, address indexed to, uint256 amount);
    event PactFinished(uint256 indexed pactId, uint256 potToCause);
    event PactCancelled(uint256 indexed pactId);
    event Claimed(address indexed token, address indexed account, uint256 amount);
    event Credited(address indexed token, address indexed account, uint256 amount);

    // ------------------------------------------------------------------ errors

    error BadTerms();
    error BadTask();
    error BadSink();
    error BadPact();
    error NotMember();
    error AlreadyJoined();
    error TooLate();
    error TransferFailed2();
    error Reentrancy();
    error NothingToClaim();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrancy();
        _lock = 2;
        _;
        _lock = 1;
    }

    /// @param callbackProxy_  Reactive callback proxy on this chain (Base Sepolia: 0x476F44b11F5C942c58f4c8E3d0300E5710743585).
    /// @param reactive_       Address of the MeltReactive contract on Reactive Lasna.
    constructor(IPayable callbackProxy_, address reactive_) payable AbstractCallback(callbackProxy_, reactive_) {}

    // ================================================================== user entry points

    /// @notice Stake against one task. Melted money goes to `sink` (a cause or a friend).
    function createSolo(
        Terms calldata t,
        address sink,
        TaskSpec calldata task,
        TaskSpec[] calldata milestones
    ) external nonReentrant returns (uint256 id) {
        _validateTerms(t);
        if (sink == address(0) || sink == msg.sender) revert BadSink();
        _pull(t.token, msg.sender, t.stake);
        id = _open(msg.sender, t, sink, 0, task, milestones);
    }

    /// @notice Create a pact (a duel is a pact of two). Each member then joins with their stake.
    /// @param tasks  One task spec per member, index-aligned with `members`.
    function createPact(
        Terms calldata t,
        address cause,
        address[] calldata members,
        TaskSpec[] calldata tasks
    ) external returns (uint256 pactId) {
        _validateTerms(t);
        uint256 n = members.length;
        if (n < 2 || n > MAX_PACT_SIZE || tasks.length != n) revert BadPact();
        if (cause == address(0)) revert BadSink();
        for (uint256 i; i < n; ++i) {
            if (members[i] == address(0)) revert BadPact();
            for (uint256 j; j < i; ++j) if (members[j] == members[i]) revert BadPact();
            _requireOwnerInTask(tasks[i], members[i]);
        }

        pactId = ++nextPactId;
        Pact storage p = _pacts[pactId];
        p.creator = msg.sender;
        p.cause = cause;
        p.status = PactStatus.Forming;
        p.size = uint8(n);
        p.terms = t;
        for (uint256 i; i < n; ++i) {
            _pactMembers[pactId].push(members[i]);
            _pactCommitmentIds[pactId].push(0);
            _pactTasks[pactId].push(tasks[i]);
        }
        emit PactCreated(pactId, msg.sender, uint8(n), cause);
    }

    /// @notice Join a pact you were invited to by staking. Must happen before the deadline.
    function joinPact(uint256 pactId, uint256 index) external nonReentrant returns (uint256 id) {
        Pact storage p = _pacts[pactId];
        if (p.status != PactStatus.Forming) revert BadPact();
        if (block.timestamp >= p.terms.deadline) revert TooLate();
        if (index >= p.size || _pactMembers[pactId][index] != msg.sender) revert NotMember();
        if (_pactCommitmentIds[pactId][index] != 0) revert AlreadyJoined();

        Terms memory t = p.terms;
        _pull(t.token, msg.sender, t.stake);
        TaskSpec[] memory none = new TaskSpec[](0);
        id = _openMem(msg.sender, t, address(0), pactId, _pactTasks[pactId][index], none);
        _pactCommitmentIds[pactId][index] = id;
        p.joined += 1;
        emit PactJoined(pactId, msg.sender, id);
        if (p.joined == p.size) {
            p.status = PactStatus.Active;
            emit PactActive(pactId);
        }
    }

    /// @notice Move melted money for one commitment. Anyone can call; the amount depends only on time.
    function settle(uint256 id) external nonReentrant {
        _settle(id);
    }

    /// @notice Settle up to MAX_SETTLE_PER_TICK open commitments. Same as a cron tick, callable by anyone.
    function poke() external nonReentrant {
        _settleBatch(MAX_SETTLE_PER_TICK);
    }

    /// @notice Withdraw refunds, winnings and sink receipts.
    function claim(address token) external nonReentrant {
        uint256 amount = claimable[token][msg.sender];
        if (amount == 0) revert NothingToClaim();
        claimable[token][msg.sender] = 0;
        _push(token, msg.sender, amount);
        emit Claimed(token, msg.sender, amount);
    }

    // ================================================================== Reactive callbacks

    /// @notice Called by the callback proxy when a subscribed task event is seen on any chain.
    /// @param rvm Overwritten by the proxy with the sending reactive contract's address.
    function onTaskEvent(
        address rvm,
        uint256 chainId,
        address emitter,
        uint256 topic0,
        uint256 topic1,
        uint256 topic2,
        uint256 topic3
    ) external onlyServiceProvider onlyCallbackSender(rvm) nonReentrant {
        // Each spec is registered under exactly one key; try every wildcard pattern.
        // Pattern 7 (all three topics wildcard) can never be registered, so it is skipped.
        for (uint256 mask; mask < 7; ++mask) {
            bytes32 key = _key(
                chainId,
                emitter,
                topic0,
                mask & 1 != 0 ? ANY : topic1,
                mask & 2 != 0 ? ANY : topic2,
                mask & 4 != 0 ? ANY : topic3
            );
            Ref[] storage refs = _keyRefs[key];
            uint256 n = refs.length < MAX_REFS_PER_KEY ? refs.length : MAX_REFS_PER_KEY;
            for (uint256 i; i < n; ++i) {
                Ref memory r = refs[i];
                if (r.slot == 0) _complete(r.id);
                else _hitMilestone(r.id, r.slot - 1);
            }
        }
    }

    /// @notice Called by the callback proxy on a cron tick while commitments are open.
    function onTick(address rvm) external onlyServiceProvider onlyCallbackSender(rvm) nonReentrant {
        _settleBatch(MAX_SETTLE_PER_TICK);
    }

    /// @notice Pays outstanding callback fees from this contract's ETH balance.
    function coveruDebt() external {
        _coverDebt();
    }

    // ================================================================== views

    function meltedNow(uint256 id) external view returns (uint256) {
        return _meltedAt(commitments[id], block.timestamp);
    }

    function openCount() external view returns (uint256) {
        return _openIds.length;
    }

    function pact(uint256 pactId)
        external
        view
        returns (Pact memory p, address[] memory members, uint256[] memory ids)
    {
        return (_pacts[pactId], _pactMembers[pactId], _pactCommitmentIds[pactId]);
    }

    function taskKey(TaskSpec calldata s) external pure returns (bytes32) {
        return _key(s.chainId, s.emitter, s.topic0, s.topic1, s.topic2, s.topic3);
    }

    // ================================================================== internals: lifecycle

    function _open(
        address owner,
        Terms calldata t,
        address sink,
        uint256 pactId,
        TaskSpec calldata task,
        TaskSpec[] calldata milestones
    ) internal returns (uint256 id) {
        if (milestones.length > MAX_MILESTONES) revert BadTask();
        TaskSpec[] memory ms = milestones;
        Terms memory tm = t;
        id = _openMem(owner, tm, sink, pactId, task, ms);
    }

    function _openMem(
        address owner,
        Terms memory t,
        address sink,
        uint256 pactId,
        TaskSpec memory task,
        TaskSpec[] memory milestones
    ) internal returns (uint256 id) {
        _requireOwnerInTask(task, owner);
        id = ++nextId;

        Commitment storage c = commitments[id];
        c.owner = owner;
        c.status = Status.Open;
        c.milestonesTotal = uint8(milestones.length);
        c.token = t.token;
        c.sink = sink;
        c.pactId = uint64(pactId);
        c.bleedStart = t.deadline + t.grace;
        c.expiry = t.deadline + t.expiryDelay;
        c.stake = t.stake;
        c.period = t.period;
        c.rateBps = t.rateBps;
        c.capBps = t.capBps;

        _keyRefs[_key(task.chainId, task.emitter, task.topic0, task.topic1, task.topic2, task.topic3)].push(
            Ref(uint64(id), 0)
        );
        for (uint256 i; i < milestones.length; ++i) {
            TaskSpec memory m = milestones[i];
            _requireOwnerInTask(m, owner);
            _keyRefs[_key(m.chainId, m.emitter, m.topic0, m.topic1, m.topic2, m.topic3)].push(
                Ref(uint64(id), uint8(i + 1))
            );
        }

        _openIdx[id] = _openIds.length + 1;
        _openIds.push(id);

        emit CommitmentCreated(id, owner, pactId, t.token, t.stake, t.deadline);
        emit Opened(id);
    }

    /// @dev Moves melt up to now; closes the commitment as Expired once past its expiry.
    function _settle(uint256 id) internal {
        Commitment storage c = commitments[id];
        if (c.status != Status.Open) return;
        if (_cancelIfPactNeverFormed(c)) return;

        bool expire = block.timestamp >= c.expiry;
        uint256 t = expire ? c.expiry : block.timestamp;
        _distributeMelt(id, t);

        if (expire) {
            c.status = Status.Expired;
            c.closedAt = c.expiry;
            uint256 refund = c.stake - c.meltedPaid;
            _credit(c.token, c.owner, refund);
            _removeOpen(id);
            emit Expired(id, refund, c.meltedPaid);
            emit Closed(id);
            if (c.pactId != 0) {
                Pact storage p = _pacts[c.pactId];
                p.closedCount += 1;
                _maybeFinishPact(c.pactId);
            }
        }
    }

    /// @dev The task's event was seen: settle melt up to now, refund the rest, pay any pact pot.
    function _complete(uint256 id) internal {
        Commitment storage c = commitments[id];
        if (c.status != Status.Open) return;
        if (_cancelIfPactNeverFormed(c)) return;
        if (block.timestamp >= c.expiry) {
            _settle(id); // too late: closes as Expired
            return;
        }

        uint256 pactId = c.pactId;
        if (pactId != 0) {
            // Settle everyone else first, so melt that accrued before this completion
            // is shared under the rules that applied when it accrued.
            uint256[] storage ids = _pactCommitmentIds[pactId];
            for (uint256 i; i < ids.length; ++i) {
                uint256 other = ids[i];
                if (other != 0 && other != id && commitments[other].status == Status.Open) {
                    _distributeMelt(other, block.timestamp);
                }
            }
        }
        _distributeMelt(id, block.timestamp);

        c.status = Status.Done;
        c.closedAt = uint64(block.timestamp);
        uint256 refund = c.stake - c.meltedPaid;
        _credit(c.token, c.owner, refund);
        _removeOpen(id);
        emit Completed(id, refund, c.meltedPaid);
        emit Closed(id);

        if (pactId != 0) {
            Pact storage p = _pacts[pactId];
            p.doneCount += 1;
            p.closedCount += 1;
            if (p.doneCount == 1 && p.pot > 0) {
                uint256 pot = p.pot;
                p.pot = 0;
                _credit(c.token, c.owner, pot);
                emit PactPotPaid(pactId, c.owner, pot);
            }
            _maybeFinishPact(pactId);
        }
    }

    /// @dev A milestone event: bank melt so far at the old rate, then lower the rate.
    function _hitMilestone(uint256 id, uint8 index) internal {
        Commitment storage c = commitments[id];
        if (c.status != Status.Open) return;
        uint8 bit = uint8(1) << index;
        if (c.milestoneMask & bit != 0) return;
        if (_cancelIfPactNeverFormed(c)) return;
        if (block.timestamp >= c.expiry) {
            _settle(id);
            return;
        }

        _distributeMelt(id, block.timestamp);
        c.cpMelted = c.meltedPaid;
        c.cpTime = uint64(block.timestamp);
        c.milestoneMask |= bit;
        c.milestonesHit += 1;

        uint16 newRate = uint16((uint256(c.rateBps) * (c.milestonesTotal - c.milestonesHit)) / c.milestonesTotal);
        emit MilestoneHit(id, index, newRate);
    }

    /// @dev Pacts that are not full by the time melting would start are cancelled with full refunds,
    ///      so nobody can melt into a pot only they can win.
    function _cancelIfPactNeverFormed(Commitment storage c) internal returns (bool) {
        if (c.pactId == 0) return false;
        Pact storage p = _pacts[c.pactId];
        if (p.status != PactStatus.Forming) return false;
        if (block.timestamp < c.bleedStart) return false;
        _cancelPact(c.pactId);
        return true;
    }

    function _cancelPact(uint256 pactId) internal {
        Pact storage p = _pacts[pactId];
        p.status = PactStatus.Cancelled;
        uint256[] storage ids = _pactCommitmentIds[pactId];
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            if (id == 0) continue;
            Commitment storage c = commitments[id];
            if (c.status != Status.Open) continue;
            c.status = Status.Cancelled;
            c.closedAt = uint64(block.timestamp);
            uint256 refund = c.stake - c.meltedPaid;
            _credit(c.token, c.owner, refund);
            _removeOpen(id);
            emit Cancelled(id, refund);
            emit Closed(id);
        }
        emit PactCancelled(pactId);
    }

    function _maybeFinishPact(uint256 pactId) internal {
        Pact storage p = _pacts[pactId];
        if (p.status != PactStatus.Active || p.closedCount < p.joined) return;
        p.status = PactStatus.Finished;
        uint256 pot = p.pot;
        if (pot > 0) {
            p.pot = 0;
            _credit(p.terms.token, p.cause, pot);
        }
        emit PactFinished(pactId, pot);
    }

    // ================================================================== internals: money

    function _meltedAt(Commitment storage c, uint256 t) internal view returns (uint256) {
        if (c.status == Status.None) return 0;
        if (c.status != Status.Open && c.closedAt < t) t = c.closedAt;
        if (t > c.expiry) t = c.expiry;
        if (t < c.cpTime) t = c.cpTime;
        return MeltMath.melted(
            c.stake, c.rateBps, c.capBps, c.period, c.bleedStart, c.cpMelted, c.cpTime, c.milestonesTotal, c.milestonesHit, t
        );
    }

    function _distributeMelt(uint256 id, uint256 t) internal {
        Commitment storage c = commitments[id];
        uint256 m = _meltedAt(c, t);
        if (m <= c.meltedPaid) return;
        uint256 delta = m - c.meltedPaid;
        c.meltedPaid = uint128(m);

        if (c.pactId == 0) {
            _credit(c.token, c.sink, delta);
        } else {
            _pactMelt(c.pactId, delta, c.token);
        }
        emit Melted(id, delta);
    }

    /// @dev Before anyone finishes, melt goes to the pot. After, it is split among finishers.
    function _pactMelt(uint256 pactId, uint256 delta, address token) internal {
        Pact storage p = _pacts[pactId];
        if (p.doneCount == 0) {
            p.pot += uint128(delta);
            return;
        }
        uint256 share = delta / p.doneCount;
        uint256 rem = delta - share * p.doneCount;
        uint256[] storage ids = _pactCommitmentIds[pactId];
        bool first = true;
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            if (id == 0 || commitments[id].status != Status.Done) continue;
            uint256 amt = share;
            if (first) {
                amt += rem;
                first = false;
            }
            _credit(token, commitments[id].owner, amt);
        }
    }

    function _settleBatch(uint256 max) internal {
        uint256 n = _openIds.length;
        if (n == 0) return;
        uint256 count = n < max ? n : max;
        uint256 start = tickCursor % n;
        uint256[] memory batch = new uint256[](count);
        for (uint256 i; i < count; ++i) batch[i] = _openIds[(start + i) % n];
        for (uint256 i; i < count; ++i) _settle(batch[i]);
        uint256 left = _openIds.length;
        tickCursor = left == 0 ? 0 : (start + count) % left;
    }

    function _credit(address token, address to, uint256 amount) internal {
        if (amount == 0) return;
        claimable[token][to] += amount;
        emit Credited(token, to, amount);
    }

    function _pull(address token, address from, uint256 amount) internal {
        uint256 beforeBal = IERC20Min(token).balanceOf(address(this));
        (bool ok, bytes memory ret) =
            token.call(abi.encodeWithSelector(IERC20Min.transferFrom.selector, from, address(this), amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed2();
        // Reject fee-on-transfer tokens: the vault must hold exactly what it owes.
        if (IERC20Min(token).balanceOf(address(this)) - beforeBal != amount) revert BadTerms();
    }

    function _push(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(IERC20Min.transfer.selector, to, amount));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed2();
    }

    // ================================================================== internals: bookkeeping

    function _removeOpen(uint256 id) internal {
        uint256 idx = _openIdx[id];
        if (idx == 0) return;
        uint256 last = _openIds[_openIds.length - 1];
        _openIds[idx - 1] = last;
        _openIdx[last] = idx;
        _openIds.pop();
        delete _openIdx[id];
    }

    function _validateTerms(Terms calldata t) internal view {
        if (t.token == address(0) || t.stake == 0) revert BadTerms();
        if (t.rateBps == 0 || t.rateBps > 10_000) revert BadTerms();
        if (t.capBps == 0 || t.capBps > 10_000) revert BadTerms();
        if (t.period < MIN_PERIOD) revert BadTerms();
        if (t.deadline <= block.timestamp) revert BadTerms();
        if (t.expiryDelay <= t.grace) revert BadTerms();
    }

    /// @dev The task must be the owner's own action: their address in topic1, 2 or 3.
    ///      This stops anyone staking on (or spamming) someone else's events.
    function _requireOwnerInTask(TaskSpec memory s, address owner) internal pure {
        uint256 o = uint256(uint160(owner));
        if (s.emitter == address(0) || s.topic0 == ANY || s.chainId == 0) revert BadTask();
        if (s.topic1 != o && s.topic2 != o && s.topic3 != o) revert BadTask();
    }

    function _key(uint256 chainId, address emitter, uint256 t0, uint256 t1, uint256 t2, uint256 t3)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(chainId, emitter, t0, t1, t2, t3));
    }
}
