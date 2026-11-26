// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {MockGovernor} from "../src/mocks/MockGovernor.sol";

/// @notice Step 5, on Base Sepolia: do the task. Votes on a fresh proposal, which emits VoteCast
///         with your address. Reactive sees it and tells the vault, which stops the melt.
///   forge script script/5_DemoVote.s.sol --rpc-url base_sepolia --broadcast
/// Env: PRIVATE_KEY (the same account that ran script 4), MOCK_GOVERNOR
/// A fresh proposal is created each run, so you can repeat the demo (one vote per proposal).
contract DemoVote is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        MockGovernor gov = MockGovernor(vm.envAddress("MOCK_GOVERNOR"));
        vm.startBroadcast(pk);
        uint256 pid = gov.propose("Demo proposal");
        gov.castVote(pid, 1);
        vm.stopBroadcast();
        console2.log("Voted on proposal", pid, "as", vm.addr(pk));
        console2.log("Watch the vault on Basescan for Completed(id, ...) within a minute or so.");
    }
}
