// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {MeltReactive} from "../src/MeltReactive.sol";

/// @notice Step 7, on Reactive Lasna: tell MeltReactive to watch the new multisig's approvals.
///   forge script script/7_WireMultisig.s.sol --rpc-url lasna --broadcast
/// Env: PRIVATE_KEY (the MeltReactive owner), MELT_REACTIVE, BOND_MULTISIG
contract WireMultisig is Script {
    uint256 constant BASE_SEPOLIA = 84532;
    uint256 constant APPROVED = uint256(keccak256("Approved(uint256,address)"));

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        MeltReactive r = MeltReactive(payable(vm.envAddress("MELT_REACTIVE")));
        address safe = vm.envAddress("BOND_MULTISIG");

        vm.startBroadcast(pk);
        r.addSource(BASE_SEPOLIA, safe, APPROVED);
        vm.stopBroadcast();

        console2.log("Reactive now watches Approved() on", safe);
    }
}
