// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {MockMultisig} from "../src/mocks/MockMultisig.sol";

/// @notice Step 6, on Base Sepolia: a multisig whose signers are wallets you control, for the
///         Signer Bond demo. (The one from step 2 has throwaway signers, so only the deployer
///         could ever sign on it.)
///   forge script script/6_DeployMultisig.s.sol --rpc-url base_sepolia --broadcast
/// Env: PRIVATE_KEY, BOND_SIGNERS (comma-separated addresses, 2 to 10, e.g. "0xabc…,0xdef…")
/// Threshold is every signer, so each of them can approve before the transaction executes.
contract DeployMultisig is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address[] memory signers = vm.envAddress("BOND_SIGNERS", ",");
        require(signers.length >= 2 && signers.length <= 10, "need 2 to 10 BOND_SIGNERS");

        vm.startBroadcast(pk);
        MockMultisig safe = new MockMultisig(signers, signers.length);
        vm.stopBroadcast();

        console2.log("Bond multisig:", address(safe));
        console2.log("Signers:", signers.length);
        console2.log("Next: put it in .env as BOND_MULTISIG, run script 7 on Lasna,");
        console2.log("and set VITE_MULTISIG in the frontend's .env.local.");
    }
}
