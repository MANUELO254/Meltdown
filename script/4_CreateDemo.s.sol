// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {MeltVault} from "../src/MeltVault.sol";
import {Presets} from "../src/Presets.sol";

interface IUSDC {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
}

/// @notice Step 4, on Base Sepolia: stake test USDC on "I will vote on the demo governor".
///   forge script script/4_CreateDemo.s.sol --rpc-url base_sepolia --broadcast
/// Env: PRIVATE_KEY, MELT_VAULT, MOCK_GOVERNOR
/// Optional: PRESET (0 Urgent, 1 Normal, 2 Long, 3 Demo; default 3), STAKE (USDC units, 6 decimals;
///           default 2000000 = 2 USDC), DEADLINE_IN (seconds from now; default 120),
///           CAUSE (where melted stake goes; default 0x...dEaD), USDC (default Circle's Base Sepolia).
/// Then run script 5 to vote, which should stop the melt.
contract CreateDemo is Script {
    uint256 constant VOTECAST = uint256(keccak256("VoteCast(address,uint256,uint8,uint256,string)"));

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address me = vm.addr(pk);
        MeltVault vault = MeltVault(payable(vm.envAddress("MELT_VAULT")));
        address gov = vm.envAddress("MOCK_GOVERNOR");
        address usdc = vm.envOr("USDC", address(0x036CbD53842c5426634e7929541eC2318f3dCF7e));
        uint256 preset = vm.envOr("PRESET", uint256(3));
        uint128 stake = uint128(vm.envOr("STAKE", uint256(2_000_000)));
        uint256 deadlineIn = vm.envOr("DEADLINE_IN", uint256(120));
        address cause = vm.envOr("CAUSE", address(0x000000000000000000000000000000000000dEaD));

        require(preset <= 3, "PRESET must be 0..3");
        require(IUSDC(usdc).balanceOf(me) >= stake, "not enough USDC: use faucet.circle.com (Base Sepolia)");

        MeltVault.Terms memory t =
            Presets.terms(Presets.Kind(preset), usdc, stake, uint64(block.timestamp + deadlineIn));
        MeltVault.TaskSpec memory task =
            MeltVault.TaskSpec(block.chainid, gov, VOTECAST, uint256(uint160(me)), vault.ANY(), vault.ANY());
        MeltVault.TaskSpec[] memory none = new MeltVault.TaskSpec[](0);

        vm.startBroadcast(pk);
        IUSDC(usdc).approve(address(vault), stake);
        uint256 id = vault.createSolo(t, cause, task, none);
        vm.stopBroadcast();

        console2.log("Commitment id:   ", id);
        console2.log("Staker:          ", me);
        console2.log("Stake (USDC e6): ", uint256(stake));
        console2.log("Deadline (unix): ", uint256(t.deadline));
        console2.log("Melting starts:  ", uint256(t.deadline) + uint256(t.grace));
        console2.log("Closes as failed:", uint256(t.deadline) + uint256(t.expiryDelay));
        console2.log("Now run script 5 to vote and stop the melt.");
    }
}
