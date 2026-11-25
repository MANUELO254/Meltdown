// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {MeltReactive} from "../src/MeltReactive.sol";

/// @notice Step 1, on Reactive Lasna:
///   forge script script/1_DeployReactive.s.sol --rpc-url lasna --broadcast
/// Env: PRIVATE_KEY, CRON_TOPIC (optional, defaults to Cron10 for demos), REACT_FUNDING (wei, optional)
contract DeployReactive is Script {
    uint256 constant CRON10 = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        uint256 cron = vm.envOr("CRON_TOPIC", CRON10);
        uint256 funding = vm.envOr("REACT_FUNDING", uint256(1 ether));
        vm.startBroadcast(pk);
        MeltReactive r = new MeltReactive{value: funding}(cron);
        vm.stopBroadcast();
        console2.log("MeltReactive:", address(r));
    }
}
