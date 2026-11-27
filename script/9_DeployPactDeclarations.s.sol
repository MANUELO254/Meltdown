// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {MeltVault} from "../src/MeltVault.sol";
import {PactDeclarations} from "../src/PactDeclarations.sol";

/// @notice Step 9, on Base Sepolia: where write-your-own duels and bonds keep their goal and referee.
///   forge script script/9_DeployPactDeclarations.s.sol --rpc-url base_sepolia --broadcast
/// Env: PRIVATE_KEY, MELT_VAULT
/// No Reactive wiring needed: Reactive already watches ProofOfDone (script 3).
contract DeployPactDeclarations is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        MeltVault vault = MeltVault(payable(vm.envAddress("MELT_VAULT")));
        vm.startBroadcast(pk);
        PactDeclarations pd = new PactDeclarations(vault);
        vm.stopBroadcast();
        console2.log("PactDeclarations:", address(pd));
        console2.log("Set VITE_PACT_DECLARATIONS in the frontend's .env.local");
    }
}
