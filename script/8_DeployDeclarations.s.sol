// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {Declarations} from "../src/Declarations.sol";

/// @notice Step 8, on Base Sepolia: where free-text pledges keep their words and their watcher.
///   forge script script/8_DeployDeclarations.s.sol --rpc-url base_sepolia --broadcast
/// Env: PRIVATE_KEY, MELT_VAULT
/// No Reactive wiring needed: Reactive already watches ProofOfDone (script 3), and this
/// contract is display-only.
contract DeployDeclarations is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address vault = vm.envAddress("MELT_VAULT");
        vm.startBroadcast(pk);
        Declarations d = new Declarations(vault);
        vm.stopBroadcast();
        console2.log("Declarations:", address(d));
        console2.log("Set VITE_DECLARATIONS in the frontend's .env.local");
    }
}
