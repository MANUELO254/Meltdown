// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test} from "forge-std/Test.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {AbstractPayer} from "reactive-lib/base/AbstractPayer.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";

import {MeltVault} from "../src/MeltVault.sol";
import {MeltReactive} from "../src/MeltReactive.sol";
import {Presets} from "../src/Presets.sol";
import {Declarations} from "../src/Declarations.sol";
import {PactDeclarations} from "../src/PactDeclarations.sol";
import {ProofOfDone} from "../src/ProofOfDone.sol";
import {MockGovernor} from "../src/mocks/MockGovernor.sol";
import {MockMultisig} from "../src/mocks/MockMultisig.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";

/// @notice Stands in for both the Reactive system contract (0x8888…) and the callback proxy.
///         When autoDeliver is on, a callback request is delivered straight to the recipient,
///         with the first argument overwritten by the requesting contract, as the real proxy does.
contract MockSystem {
    struct Cfg {
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    bool public autoDeliver;
    uint256 public callbackCount;
    uint256 public subscriptionCount;
    bytes public lastPayload;

    function setAutoDeliver(bool v) external {
        autoDeliver = v;
    }

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external {
        subscriptionCount += 1;
    }

    function unsubscribe(uint256, address, uint256, uint256, uint256, uint256) external {
        subscriptionCount -= 1;
    }

    function debt(address) external pure returns (uint256) {
        return 0;
    }

    receive() external payable {}

    function requestCallbackV_1_0(Cfg calldata cfg) external {
        bytes memory p = cfg.payload;
        address sender = msg.sender;
        assembly {
            mstore(add(p, 36), sender)
        }
        lastPayload = p;
        callbackCount += 1;
        if (autoDeliver) {
            (bool ok, bytes memory ret) = cfg.recipient.call{gas: cfg.gasLimit}(p);
            if (!ok) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
        }
    }
}

contract MeltdownTest is Test {
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant CRON_SOURCE = 0x0000000000000000000000000000000000fffFfF;
    uint256 constant CRON10 = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;

    uint256 constant VOTECAST = uint256(keccak256("VoteCast(address,uint256,uint8,uint256,string)"));
    uint256 constant DONE = uint256(keccak256("Done(address,address,bytes32)"));
    uint256 constant APPROVED = uint256(keccak256("Approved(uint256,address)"));
    uint256 constant OPENED = uint256(keccak256("Opened(uint256)"));

    uint256 ANY;

    MockSystem sys;
    MeltReactive reactive;
    MeltVault vault;
    MockGovernor gov;
    ProofOfDone pod;
    MockERC20 usdc;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");
    address cause = makeAddr("cause");

    function setUp() public {
        vm.warp(1_000_000);
        vm.etch(SYSTEM, address(new MockSystem()).code);
        sys = MockSystem(payable(SYSTEM));
        sys.setAutoDeliver(true);

        reactive = new MeltReactive(CRON10);
        vault = new MeltVault(IPayable(payable(SYSTEM)), address(reactive));
        reactive.setVault(block.chainid, address(vault));
        ANY = vault.ANY();

        gov = new MockGovernor();
        gov.propose("Fund the grants round");
        pod = new ProofOfDone();
        reactive.addSource(block.chainid, address(gov), VOTECAST);
        reactive.addSource(block.chainid, address(pod), DONE);

        usdc = new MockERC20("Test USDC", "tUSDC", 6);
        address[3] memory people = [alice, bob, carol];
        for (uint256 i; i < 3; ++i) {
            usdc.mint(people[i], 1_000e6);
            vm.prank(people[i]);
            usdc.approve(address(vault), type(uint256).max);
        }
    }

    // ------------------------------------------------------------------ helpers

    function _terms(uint128 stake, uint16 rateBps, uint32 period, uint64 deadline)
        internal
        view
        returns (MeltVault.Terms memory)
    {
        return MeltVault.Terms({
            token: address(usdc),
            stake: stake,
            rateBps: rateBps,
            capBps: 5_000,
            period: period,
            deadline: deadline,
            grace: 0,
            expiryDelay: 7 days
        });
    }

    function _voteTask(address who) internal view returns (MeltVault.TaskSpec memory) {
        return MeltVault.TaskSpec(block.chainid, address(gov), VOTECAST, uint256(uint160(who)), ANY, ANY);
    }

    function _log(address emitter, uint256 t0, uint256 t1, uint256 t2, uint256 t3)
        internal
        view
        returns (IReactive.LogRecord memory l)
    {
        l.chainId = block.chainid;
        l.contractAddress = emitter;
        l.topic0 = t0;
        l.topic1 = t1;
        l.topic2 = t2;
        l.topic3 = t3;
        l.opCode = 4;
    }

    function _react(IReactive.LogRecord memory l) internal {
        vm.prank(SYSTEM);
        reactive.react(l);
    }

    /// @dev Cast a vote and relay the resulting event through the reactive contract.
    function _vote(address who) internal {
        vm.prank(who);
        gov.castVote(1, 1);
        _react(_log(address(gov), VOTECAST, uint256(uint160(who)), 0, 0));
    }

    function _solo(address who, uint128 stake, uint16 rate) internal returns (uint256 id) {
        MeltVault.TaskSpec[] memory none = new MeltVault.TaskSpec[](0);
        vm.prank(who);
        id = vault.createSolo(_terms(stake, rate, 1 hours, uint64(block.timestamp + 1 hours)), cause, _voteTask(who), none);
    }

    function _duel(uint128 stake, uint16 rate) internal returns (uint256 pactId, uint256 a, uint256 b) {
        address[] memory members = new address[](2);
        members[0] = alice;
        members[1] = bob;
        MeltVault.TaskSpec[] memory tasks = new MeltVault.TaskSpec[](2);
        tasks[0] = _voteTask(alice);
        tasks[1] = _voteTask(bob);
        pactId = vault.createPact(_terms(stake, rate, 1 hours, uint64(block.timestamp + 1 hours)), cause, members, tasks);
        vm.prank(alice);
        a = vault.joinPact(pactId, 0);
        vm.prank(bob);
        b = vault.joinPact(pactId, 1);
    }

    function _status(uint256 id) internal view returns (MeltVault.Status s) {
        (, s,,,,,,,,,,,,,,,,) = vault.commitments(id);
    }

    // ------------------------------------------------------------------ solo

    function test_Solo_WorkedExampleFromSpec() public {
        // 20 USDC, 2%/h, deadline in 1h, voted 3h10m after the deadline: 1.2 melted, 18.8 back.
        uint256 id = _solo(alice, 20e6, 200);
        vm.warp(block.timestamp + 1 hours + 3 hours + 10 minutes);
        _vote(alice);

        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 18.8e6);
        assertEq(vault.claimable(address(usdc), cause), 1.2e6);
    }

    function test_Solo_DoneBeforeDeadlineMeltsNothing() public {
        uint256 id = _solo(alice, 20e6, 200);
        _vote(alice);
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 20e6);
        assertEq(vault.claimable(address(usdc), cause), 0);
    }

    function test_Solo_MeltStopsAtCapThenExpires() public {
        uint256 id = _solo(alice, 20e6, 200);
        vm.warp(block.timestamp + 1 hours + 40 hours);
        vault.settle(id);
        assertEq(vault.claimable(address(usdc), cause), 10e6, "cap is 50%");

        vm.warp(block.timestamp + 8 days);
        vault.settle(id);
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Expired));
        assertEq(vault.claimable(address(usdc), alice), 10e6);
    }

    function test_Solo_ClaimPaysOut() public {
        _solo(alice, 20e6, 200);
        _vote(alice);
        uint256 before = usdc.balanceOf(alice);
        vm.prank(alice);
        vault.claim(address(usdc));
        assertEq(usdc.balanceOf(alice) - before, 20e6);
        vm.expectRevert(MeltVault.NothingToClaim.selector);
        vm.prank(alice);
        vault.claim(address(usdc));
    }

    function test_Solo_SomeoneElsesVoteDoesNotCount() public {
        uint256 id = _solo(alice, 20e6, 200);
        _vote(bob);
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Open));
    }

    function test_Solo_LateVoteAfterExpiryClosesAsExpired() public {
        uint256 id = _solo(alice, 20e6, 200);
        vm.warp(block.timestamp + 9 days);
        _vote(alice);
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Expired));
        assertEq(vault.claimable(address(usdc), alice), 10e6);
    }

    // ------------------------------------------------------------------ validation and access

    function test_Revert_TaskMustBeOwnersOwnAction() public {
        MeltVault.TaskSpec[] memory none = new MeltVault.TaskSpec[](0);
        MeltVault.Terms memory t = _terms(20e6, 200, 1 hours, uint64(block.timestamp + 1 hours));
        vm.prank(alice);
        vm.expectRevert(MeltVault.BadTask.selector);
        vault.createSolo(t, cause, _voteTask(bob), none);
    }

    function test_Revert_SinkCannotBeSelf() public {
        MeltVault.TaskSpec[] memory none = new MeltVault.TaskSpec[](0);
        MeltVault.Terms memory t = _terms(20e6, 200, 1 hours, uint64(block.timestamp + 1 hours));
        vm.prank(alice);
        vm.expectRevert(MeltVault.BadSink.selector);
        vault.createSolo(t, alice, _voteTask(alice), none);
    }

    function test_Revert_CallbackOnlyFromProxy() public {
        vm.expectRevert(abi.encodeWithSelector(AbstractPayer.NotAuthorized.selector, address(this), SYSTEM));
        vault.onTaskEvent(address(reactive), block.chainid, address(gov), VOTECAST, uint256(uint160(alice)), 0, 0);
    }

    function test_Revert_CallbackOnlyFromOurReactiveContract() public {
        address impostor = makeAddr("impostor");
        vm.prank(SYSTEM);
        vm.expectRevert(
            abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, impostor, address(reactive))
        );
        vault.onTaskEvent(impostor, block.chainid, address(gov), VOTECAST, uint256(uint160(alice)), 0, 0);
    }

    function test_Revert_ReactOnlyFromSystem() public {
        vm.expectRevert();
        reactive.react(_log(address(gov), VOTECAST, uint256(uint160(alice)), 0, 0));
    }

    function test_Revert_ReactiveAdminOnlyOwner() public {
        vm.prank(alice);
        vm.expectRevert(MeltReactive.OnlyOwner.selector);
        reactive.addSource(1, address(1), 1);
    }

    function test_UnknownSourceIsIgnored() public {
        uint256 before = sys.callbackCount();
        _react(_log(makeAddr("randomContract"), VOTECAST, uint256(uint160(alice)), 0, 0));
        assertEq(sys.callbackCount(), before);
    }

    // ------------------------------------------------------------------ duels and pacts

    function test_Duel_FirstFinisherTakesPotThenLaterMelt() public {
        (, uint256 a, uint256 b) = _duel(50e6, 500); // 5%/h of 50 = 2.5 per hour each
        vm.warp(block.timestamp + 1 hours + 4 hours);
        _vote(alice); // both melted 10 into the pot; alice takes it

        assertEq(uint8(_status(a)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 40e6 + 20e6);

        vm.warp(block.timestamp + 2 hours); // bob melts 5 more, straight to alice
        _vote(bob);
        assertEq(uint8(_status(b)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 65e6);
        assertEq(vault.claimable(address(usdc), bob), 35e6);
        assertEq(vault.claimable(address(usdc), cause), 0);
    }

    function test_Pact_CancelledIfNotFullByDeadline() public {
        address[] memory members = new address[](2);
        members[0] = alice;
        members[1] = bob;
        MeltVault.TaskSpec[] memory tasks = new MeltVault.TaskSpec[](2);
        tasks[0] = _voteTask(alice);
        tasks[1] = _voteTask(bob);
        uint256 pactId =
            vault.createPact(_terms(50e6, 500, 1 hours, uint64(block.timestamp + 1 hours)), cause, members, tasks);
        vm.prank(alice);
        uint256 a = vault.joinPact(pactId, 0);

        vm.warp(block.timestamp + 5 hours);
        vault.settle(a);
        assertEq(uint8(_status(a)), uint8(MeltVault.Status.Cancelled));
        assertEq(vault.claimable(address(usdc), alice), 50e6, "full refund, no melt");

        vm.prank(bob);
        vm.expectRevert(MeltVault.BadPact.selector);
        vault.joinPact(pactId, 1);
    }

    function test_Pact_NobodyFinishesPotGoesToCause() public {
        (, uint256 a, uint256 b) = _duel(50e6, 500);
        vm.warp(block.timestamp + 9 days);
        vault.settle(a);
        vault.settle(b);
        assertEq(vault.claimable(address(usdc), alice), 25e6);
        assertEq(vault.claimable(address(usdc), bob), 25e6);
        assertEq(vault.claimable(address(usdc), cause), 50e6);
    }

    function test_SignerBond_LateSignersPayTheOnesWhoSigned() public {
        address[] memory signers = new address[](3);
        signers[0] = alice;
        signers[1] = bob;
        signers[2] = carol;
        MockMultisig safe = new MockMultisig(signers, 3);
        reactive.addSource(block.chainid, address(safe), APPROVED);
        vm.prank(alice);
        uint256 txId = safe.propose("Pay the auditors");

        MeltVault.TaskSpec[] memory tasks = new MeltVault.TaskSpec[](3);
        for (uint256 i; i < 3; ++i) {
            tasks[i] = MeltVault.TaskSpec(block.chainid, address(safe), APPROVED, txId, uint256(uint160(signers[i])), ANY);
        }
        uint256 pactId =
            vault.createPact(_terms(30e6, 1_000, 1 hours, uint64(block.timestamp + 1 hours)), cause, signers, tasks);
        for (uint256 i; i < 3; ++i) {
            vm.prank(signers[i]);
            vault.joinPact(pactId, i);
        }

        // Alice signs on time. Bob signs 2h late, carol 4h late. 10%/h of 30 = 3 per hour.
        vm.prank(alice);
        safe.approve(txId);
        _react(_log(address(safe), APPROVED, txId, uint256(uint160(alice)), 0));

        vm.warp(block.timestamp + 1 hours + 2 hours);
        vm.prank(bob);
        safe.approve(txId);
        _react(_log(address(safe), APPROVED, txId, uint256(uint160(bob)), 0));
        // bob melted 6 -> alice; carol melted 6 so far -> alice (only alice had signed)
        assertEq(vault.claimable(address(usdc), alice), 30e6 + 12e6);
        assertEq(vault.claimable(address(usdc), bob), 24e6);

        vm.warp(block.timestamp + 2 hours);
        vm.prank(carol);
        safe.approve(txId);
        _react(_log(address(safe), APPROVED, txId, uint256(uint160(carol)), 0));
        // carol's next 6 split between alice and bob
        assertEq(vault.claimable(address(usdc), alice), 45e6);
        assertEq(vault.claimable(address(usdc), bob), 27e6);
        assertEq(vault.claimable(address(usdc), carol), 18e6);
    }

    // ------------------------------------------------------------------ milestones

    function test_Milestone_SlowsTheBleed() public {
        // 100 USDC, 10%/h, two milestones attested by carol, final task = vote.
        MeltVault.TaskSpec[] memory ms = new MeltVault.TaskSpec[](2);
        ms[0] = MeltVault.TaskSpec(block.chainid, address(pod), DONE, uint256(uint160(alice)), uint256(uint160(carol)), uint256(keccak256("draft")));
        ms[1] = MeltVault.TaskSpec(block.chainid, address(pod), DONE, uint256(uint160(alice)), uint256(uint160(carol)), uint256(keccak256("review")));
        vm.prank(alice);
        uint256 id = vault.createSolo(_terms(100e6, 1_000, 1 hours, uint64(block.timestamp + 1 hours)), cause, _voteTask(alice), ms);

        vm.warp(block.timestamp + 1 hours + 2 hours); // 20 melted at 10%/h
        vm.prank(carol);
        pod.attest(alice, keccak256("draft"));
        _react(_log(address(pod), DONE, uint256(uint160(alice)), uint256(uint160(carol)), uint256(keccak256("draft"))));
        assertEq(vault.claimable(address(usdc), cause), 20e6);

        vm.warp(block.timestamp + 2 hours); // now 5%/h -> +10
        vault.settle(id);
        assertEq(vault.claimable(address(usdc), cause), 30e6);

        _vote(alice);
        assertEq(vault.claimable(address(usdc), alice), 70e6);
    }

    function test_Milestone_SelfAttestationIsImpossible() public {
        vm.prank(alice);
        vm.expectRevert(ProofOfDone.SelfAttest.selector);
        pod.attest(alice, keccak256("draft"));
    }

    // ------------------------------------------------------------------ clock

    function test_Cron_TicksOnlyWhileSomethingIsOpen() public {
        IReactive.LogRecord memory cron = _log(CRON_SOURCE, CRON10, 0, 0, 0);
        uint256 before = sys.callbackCount();
        _react(cron);
        assertEq(sys.callbackCount(), before, "nothing open, no callback");

        uint256 id = _solo(alice, 20e6, 200);
        IReactive.LogRecord memory opened = _log(address(vault), OPENED, id, 0, 0);
        _react(opened);
        assertEq(reactive.openCount(), 1);

        vm.warp(block.timestamp + 1 hours + 5 hours);
        _react(cron);
        assertEq(sys.callbackCount(), before + 1);
        assertEq(vault.claimable(address(usdc), cause), 2e6, "tick moved 5h of melt");
    }

    // ------------------------------------------------------------------ invariants

    /// @notice Whatever the timing, a duel never creates or destroys money.
    function testFuzz_Duel_Conserves(uint32 aLate, uint32 bLate, bool aFirst) public {
        aLate = uint32(bound(aLate, 0, 10 days));
        bLate = uint32(bound(bLate, 0, 10 days));
        (, uint256 a, uint256 b) = _duel(50e6, 500);
        uint256 deadline = block.timestamp + 1 hours;

        (address p1, uint32 l1, address p2, uint32 l2) = aFirst ? (alice, aLate, bob, bLate) : (bob, bLate, alice, aLate);
        if (l2 < l1) l2 = l1;
        vm.warp(deadline + l1);
        _vote(p1);
        vm.warp(deadline + l2);
        _vote(p2);
        vm.warp(deadline + 11 days);
        vault.settle(a);
        vault.settle(b);

        uint256 total = vault.claimable(address(usdc), alice) + vault.claimable(address(usdc), bob)
            + vault.claimable(address(usdc), cause);
        assertEq(total, 100e6);
        assertEq(usdc.balanceOf(address(vault)), 100e6);
    }

    function testFuzz_Solo_MeltNeverExceedsCap(uint32 late, uint16 rate) public {
        rate = uint16(bound(rate, 1, 10_000));
        late = uint32(bound(late, 0, 30 days));
        uint256 id = _solo(alice, 20e6, rate);
        vm.warp(block.timestamp + 1 hours + late);
        vault.settle(id);
        assertLe(vault.claimable(address(usdc), cause), 10e6);
        assertEq(
            vault.claimable(address(usdc), cause) + vault.claimable(address(usdc), alice)
                + (_status(id) == MeltVault.Status.Open ? 20e6 - vault.meltedNow(id) : 0),
            20e6
        );
    }

    // ------------------------------------------------------------------ presets

    function _presetSolo(Presets.Kind k, uint128 stake) internal returns (uint256 id, uint64 bleedStart) {
        uint64 deadline = uint64(block.timestamp + 1 hours);
        MeltVault.Terms memory t = Presets.terms(k, address(usdc), stake, deadline);
        bleedStart = deadline + t.grace;
        MeltVault.TaskSpec[] memory none = new MeltVault.TaskSpec[](0);
        vm.prank(alice);
        id = vault.createSolo(t, cause, _voteTask(alice), none);
    }

    function _checkPreset(Presets.Kind k, uint16 rate, uint32 period, uint32 cap) internal {
        (uint16 r, uint32 p,) = Presets.params(k);
        assertEq(r, rate);
        assertEq(p, period);
        assertEq(Presets.periodsToCap(k), cap);

        (uint256 id, uint64 bleedStart) = _presetSolo(k, 100e6);

        // nothing melts before the bleed starts
        vm.warp(bleedStart);
        assertEq(vault.meltedNow(id), 0);

        // one period in: exactly one step
        vm.warp(bleedStart + period);
        assertEq(vault.meltedNow(id), uint256(100e6) * rate / 10_000);

        // the step before the cap is still below it (when the cap is not an exact multiple)
        vm.warp(bleedStart + uint256(cap - 1) * period);
        assertLt(vault.meltedNow(id), 50e6 + 1);

        // at the cap period and long after: exactly 50%
        vm.warp(bleedStart + uint256(cap) * period);
        assertEq(vault.meltedNow(id), 50e6);
        vm.warp(bleedStart + uint256(cap + 3) * period);
        assertEq(vault.meltedNow(id), 50e6);
    }

    function test_Preset_Urgent() public {
        _checkPreset(Presets.Kind.Urgent, 200, 1 hours, 25);
    }

    function test_Preset_Normal() public {
        _checkPreset(Presets.Kind.Normal, 1_000, 1 days, 5);
    }

    function test_Preset_Long() public {
        _checkPreset(Presets.Kind.Long, 1_500, 1 weeks, 4);
    }

    function test_Preset_Demo() public {
        _checkPreset(Presets.Kind.Demo, 1_000, 1 minutes, 5);
    }

    function test_Preset_Long_StepsAre15_30_45_then50() public {
        (uint256 id, uint64 bleedStart) = _presetSolo(Presets.Kind.Long, 100e6);
        vm.warp(bleedStart + 1 weeks);
        assertEq(vault.meltedNow(id), 15e6);
        vm.warp(bleedStart + 2 weeks);
        assertEq(vault.meltedNow(id), 30e6);
        vm.warp(bleedStart + 3 weeks);
        assertEq(vault.meltedNow(id), 45e6);
        vm.warp(bleedStart + 4 weeks);
        assertEq(vault.meltedNow(id), 50e6);
    }

    /// Every preset stays open long enough to reach its cap, then closes as failed with 50/50 split.
    function test_Preset_ExpiresAfterReachingCap() public {
        Presets.Kind[4] memory kinds =
            [Presets.Kind.Urgent, Presets.Kind.Normal, Presets.Kind.Long, Presets.Kind.Demo];
        for (uint256 i; i < kinds.length; ++i) {
            uint256 causeBefore = vault.claimable(address(usdc), cause);
            uint256 aliceBefore = vault.claimable(address(usdc), alice);
            (uint256 id, uint64 bleedStart) = _presetSolo(kinds[i], 100e6);
            (, uint32 period,) = Presets.params(kinds[i]);

            // still open one period after the cap is reached
            vm.warp(bleedStart + uint256(Presets.periodsToCap(kinds[i])) * period);
            vault.settle(id);
            assertEq(uint8(_status(id)), uint8(MeltVault.Status.Open));

            // closed once the expiry passes
            vm.warp(bleedStart + uint256(Presets.periodsToCap(kinds[i]) + 1) * period + 1);
            vault.settle(id);
            assertEq(uint8(_status(id)), uint8(MeltVault.Status.Expired));
            assertEq(vault.claimable(address(usdc), cause) - causeBefore, 50e6);
            assertEq(vault.claimable(address(usdc), alice) - aliceBefore, 50e6);
        }
    }

    /// Doing the task during the grace period costs nothing.
    function _checkDoneInGrace(Presets.Kind k) internal {
        (uint256 id, uint64 bleedStart) = _presetSolo(k, 100e6);
        vm.warp(bleedStart - 1);
        _vote(alice);
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 100e6);
        assertEq(vault.claimable(address(usdc), cause), 0);
    }

    function test_Preset_Urgent_DoneInGraceCostsNothing() public {
        _checkDoneInGrace(Presets.Kind.Urgent);
    }

    function test_Preset_Normal_DoneInGraceCostsNothing() public {
        _checkDoneInGrace(Presets.Kind.Normal);
    }

    function test_Preset_Long_DoneInGraceCostsNothing() public {
        _checkDoneInGrace(Presets.Kind.Long);
    }

    // ------------------------------------------------------------------ watchers (free-text pledges)

    function _freeText(address who, address watcher, string memory text, bytes32 salt)
        internal
        returns (uint256 id, Declarations d, bytes32 ref)
    {
        d = new Declarations(address(vault));
        ref = d.taskRef(who, text, salt);
        MeltVault.TaskSpec memory task =
            MeltVault.TaskSpec(block.chainid, address(pod), DONE, uint256(uint160(who)), uint256(uint160(watcher)), uint256(ref));
        MeltVault.TaskSpec[] memory none = new MeltVault.TaskSpec[](0);
        vm.prank(who);
        id = vault.createSolo(_terms(100e6, 1_000, 1 hours, uint64(block.timestamp + 1 hours)), cause, task, none);
        vm.prank(who);
        d.declare(id, watcher, salt, text);
    }

    function test_Watcher_ConfirmationStopsTheMelt() public {
        (uint256 id, Declarations d, bytes32 ref) = _freeText(alice, carol, "Finish chapter 3", bytes32(uint256(7)));

        Declarations.Declaration memory dec = d.declarationOf(id);
        assertEq(dec.doer, alice);
        assertEq(dec.watcher, carol);
        assertEq(dec.taskRef, ref);
        assertEq(dec.text, "Finish chapter 3");
        assertEq(d.watching(carol).length, 1);
        assertEq(d.watching(carol)[0], id);

        vm.warp(block.timestamp + 1 hours + 2 hours); // past the deadline (no grace here): two periods melted
        vm.prank(carol);
        pod.attest(alice, ref);
        _react(_log(address(pod), DONE, uint256(uint160(alice)), uint256(uint160(carol)), uint256(ref)));

        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 80e6);
        assertEq(vault.claimable(address(usdc), cause), 20e6);
    }

    function test_Watcher_SomeoneElsesConfirmationDoesNothing() public {
        (uint256 id,, bytes32 ref) = _freeText(alice, carol, "Finish chapter 3", bytes32(uint256(7)));
        vm.prank(bob);
        pod.attest(alice, ref);
        _react(_log(address(pod), DONE, uint256(uint160(alice)), uint256(uint160(bob)), uint256(ref)));
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Open));
    }

    function test_Watcher_ConfirmingOtherWordsDoesNothing() public {
        (uint256 id, Declarations d,) = _freeText(alice, carol, "Finish chapter 3", bytes32(uint256(7)));
        bytes32 other = d.taskRef(alice, "Finish chapter 1", bytes32(uint256(7)));
        vm.prank(carol);
        pod.attest(alice, other);
        _react(_log(address(pod), DONE, uint256(uint160(alice)), uint256(uint160(carol)), uint256(other)));
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Open));
    }

    function test_Watcher_SameWordsDifferentSaltAreDifferentPledges() public {
        Declarations d = new Declarations(address(vault));
        assertTrue(d.taskRef(alice, "Run 5 km", bytes32(uint256(1))) != d.taskRef(alice, "Run 5 km", bytes32(uint256(2))));
        assertTrue(d.taskRef(alice, "Run 5 km", bytes32(uint256(1))) != d.taskRef(bob, "Run 5 km", bytes32(uint256(1))));
    }

    function test_Watcher_DeclareRules() public {
        (uint256 id, Declarations d,) = _freeText(alice, carol, "Finish chapter 3", bytes32(uint256(7)));

        vm.prank(alice);
        vm.expectRevert(Declarations.AlreadyDeclared.selector);
        d.declare(id, carol, bytes32(uint256(8)), "Something easier");

        uint256 id2 = _solo(alice, 10e6, 1_000);
        vm.prank(bob);
        vm.expectRevert(Declarations.NotYourCommitment.selector);
        d.declare(id2, carol, bytes32(0), "Not mine");

        vm.startPrank(alice);
        vm.expectRevert(Declarations.BadWatcher.selector);
        d.declare(id2, alice, bytes32(0), "Watch myself");
        vm.expectRevert(Declarations.BadWatcher.selector);
        d.declare(id2, address(0), bytes32(0), "Nobody watches");
        vm.expectRevert(Declarations.BadText.selector);
        d.declare(id2, carol, bytes32(0), "");
        vm.expectRevert(Declarations.BadText.selector);
        d.declare(id2, carol, bytes32(0), string(new bytes(281)));
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ write-your-own pacts (neutral referee)

    function _ownDuel(string memory text, bytes32 salt)
        internal
        returns (uint256 pactId, uint256 a, uint256 b, PactDeclarations pd)
    {
        pd = new PactDeclarations(vault);
        address[] memory members = new address[](2);
        members[0] = alice;
        members[1] = bob;
        MeltVault.TaskSpec[] memory tasks = new MeltVault.TaskSpec[](2);
        for (uint256 i; i < 2; ++i) {
            tasks[i] = MeltVault.TaskSpec(
                block.chainid, address(pod), DONE, uint256(uint160(members[i])), uint256(uint160(carol)), uint256(pd.taskRef(members[i], text, salt))
            );
        }
        vm.prank(alice);
        pactId = vault.createPact(_terms(100e6, 1_000, 1 hours, uint64(block.timestamp + 1 hours)), cause, members, tasks);
        vm.prank(alice);
        pd.declare(pactId, carol, salt, text);
        vm.prank(alice);
        a = vault.joinPact(pactId, 0);
        vm.prank(bob);
        b = vault.joinPact(pactId, 1);
    }

    function _referee(PactDeclarations pd, uint256 pactId, address member) internal {
        bytes32 ref = pd.memberTaskRef(pactId, member);
        vm.prank(carol);
        pod.attest(member, ref);
        _react(_log(address(pod), DONE, uint256(uint160(member)), uint256(uint160(carol)), uint256(ref)));
    }

    function test_PactRef_RefereeDecidesTheDuel() public {
        (uint256 pactId, uint256 a, uint256 b, PactDeclarations pd) = _ownDuel("Finish chapter 3", bytes32(uint256(5)));
        assertEq(pd.declarationOf(pactId).text, "Finish chapter 3");
        assertEq(pd.refereeing(carol)[0], pactId);

        vm.warp(block.timestamp + 1 hours + 2 hours); // both melting, 20 each into the pot
        _referee(pd, pactId, bob);
        assertEq(uint8(_status(b)), uint8(MeltVault.Status.Done));
        assertEq(uint8(_status(a)), uint8(MeltVault.Status.Open));
        // bob: his own 80 back + the pot (his 20 and alice's 20)
        assertEq(vault.claimable(address(usdc), bob), 80e6 + 40e6);
    }

    function test_PactRef_OneMembersConfirmationCantCloseAnother() public {
        (, uint256 a, uint256 b, PactDeclarations pd) = _ownDuel("Finish chapter 3", bytes32(uint256(5)));
        bytes32 bobRef = pd.memberTaskRef(1, bob);
        // carol confirms bob's fingerprint but names alice: matches nobody
        vm.prank(carol);
        pod.attest(alice, bobRef);
        _react(_log(address(pod), DONE, uint256(uint160(alice)), uint256(uint160(carol)), uint256(bobRef)));
        assertEq(uint8(_status(a)), uint8(MeltVault.Status.Open));
        assertEq(uint8(_status(b)), uint8(MeltVault.Status.Open));
    }

    function test_PactRef_DeclareRules() public {
        PactDeclarations pd = new PactDeclarations(vault);
        address[] memory members = new address[](2);
        members[0] = alice;
        members[1] = bob;
        MeltVault.TaskSpec[] memory tasks = new MeltVault.TaskSpec[](2);
        tasks[0] = _voteTask(alice);
        tasks[1] = _voteTask(bob);
        vm.prank(alice);
        uint256 pactId = vault.createPact(_terms(10e6, 1_000, 1 hours, uint64(block.timestamp + 1 hours)), cause, members, tasks);

        vm.prank(bob);
        vm.expectRevert(PactDeclarations.NotYourPact.selector);
        pd.declare(pactId, carol, bytes32(0), "Not my pact");

        vm.startPrank(alice);
        vm.expectRevert(PactDeclarations.BadReferee.selector);
        pd.declare(pactId, bob, bytes32(0), "A member can't referee");
        vm.expectRevert(PactDeclarations.BadReferee.selector);
        pd.declare(pactId, alice, bytes32(0), "Nor can the creator");
        vm.expectRevert(PactDeclarations.BadText.selector);
        pd.declare(pactId, carol, bytes32(0), "");
        pd.declare(pactId, carol, bytes32(0), "Finish chapter 3");
        vm.expectRevert(PactDeclarations.AlreadyDeclared.selector);
        pd.declare(pactId, carol, bytes32(0), "Something easier");
        vm.stopPrank();
    }

    function test_PactRef_SameFingerprintAsSoloPledges() public {
        PactDeclarations pd = new PactDeclarations(vault);
        Declarations d = new Declarations(address(vault));
        assertEq(pd.taskRef(alice, "Run 5 km", bytes32(uint256(3))), d.taskRef(alice, "Run 5 km", bytes32(uint256(3))));
    }

    // ------------------------------------------------------------------ AI-drafted tracks
    //
    // The app seals a track as one solo pledge: the task is Done(doer, referee, taskRef) and every
    // step is a milestone Done(doer, referee, stepRef(taskRef, i)). The AI referee attests a step's
    // ref when it passes, which cuts the melt rate; it attests taskRef when the last step passes.

    address referee = makeAddr("referee");

    function _stepRef(bytes32 ref, uint256 i) internal pure returns (bytes32) {
        return keccak256(abi.encode(ref, i));
    }

    function _track(uint256 steps) internal returns (uint256 id, bytes32 ref) {
        Declarations d = new Declarations(address(vault));
        string memory text = "Finish chapter 3 \xc2\xb7 track 0xabababababababababababababababababababababababababababababababab";
        bytes32 salt = bytes32(uint256(7));
        ref = d.taskRef(alice, text, salt);
        MeltVault.TaskSpec memory task =
            MeltVault.TaskSpec(block.chainid, address(pod), DONE, uint256(uint160(alice)), uint256(uint160(referee)), uint256(ref));
        MeltVault.TaskSpec[] memory ms = new MeltVault.TaskSpec[](steps);
        for (uint256 i; i < steps; ++i) {
            ms[i] = MeltVault.TaskSpec(
                block.chainid, address(pod), DONE, uint256(uint160(alice)), uint256(uint160(referee)), uint256(_stepRef(ref, i + 1))
            );
        }
        vm.prank(alice);
        id = vault.createSolo(_terms(100e6, 1_000, 1 hours, uint64(block.timestamp + 1 hours)), cause, task, ms);
        vm.prank(alice);
        d.declare(id, referee, salt, text);
    }

    function _pass(bytes32 r) internal {
        vm.prank(referee);
        pod.attest(alice, r);
        _react(_log(address(pod), DONE, uint256(uint160(alice)), uint256(uint160(referee)), uint256(r)));
    }

    function test_Track_EachPassedStepCutsTheMeltAndTheLastStopsIt() public {
        (uint256 id, bytes32 ref) = _track(5);
        for (uint256 i = 1; i <= 4; ++i) _pass(_stepRef(ref, i));
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Open));

        // late: two periods at a fifth of the rate (10% * 1/5 = 2% an hour)
        vm.warp(block.timestamp + 1 hours + 2 hours);
        _pass(ref);
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 96e6);
        assertEq(vault.claimable(address(usdc), cause), 4e6);
    }

    function test_Track_NoStepsPassedMeltsAtFullRate() public {
        (uint256 id, bytes32 ref) = _track(5);
        vm.warp(block.timestamp + 1 hours + 2 hours);
        _pass(ref);
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Done));
        assertEq(vault.claimable(address(usdc), alice), 80e6);
    }

    function test_Track_StepRefsNeverCloseThePledge() public {
        (uint256 id, bytes32 ref) = _track(5);
        for (uint256 i = 1; i <= 5; ++i) _pass(_stepRef(ref, i));
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Open));
        // passing the same step twice counts once
        _pass(_stepRef(ref, 1));
        vm.warp(block.timestamp + 1 hours + 3 hours);
        _pass(ref);
        // all five milestones hit: nothing melted even though it was late
        assertEq(vault.claimable(address(usdc), alice), 100e6);
    }

    function test_Track_OnlyTheNamedRefereeCounts() public {
        (uint256 id, bytes32 ref) = _track(3);
        vm.prank(bob);
        pod.attest(alice, ref);
        _react(_log(address(pod), DONE, uint256(uint160(alice)), uint256(uint160(bob)), uint256(ref)));
        assertEq(uint8(_status(id)), uint8(MeltVault.Status.Open));
    }

    /// Same inputs as the app and the referee service (src/lib/track.ts, agent/src/track.ts).
    function test_Track_StepRefMatchesTheApp() public pure {
        assertEq(
            _stepRef(bytes32(uint256(0x1234)), 3),
            0x763723c073cfbae27d251b45742e6578f7eb79e9310f394dd771a44fd8e2ec61
        );
    }
}
