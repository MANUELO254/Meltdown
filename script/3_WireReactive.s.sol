// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script} from "forge-std/Script.sol";
import {MeltReactive} from "../src/MeltReactive.sol";

/// @notice Step 3, back on Reactive Lasna: point at the vault and register task sources.
///   forge script script/3_WireReactive.s.sol --rpc-url lasna --broadcast
/// Env: PRIVATE_KEY, MELT_REACTIVE, MELT_VAULT, MOCK_GOVERNOR, PROOF_OF_DONE, MOCK_MULTISIG,
///      UNICHAIN_GOVERNOR (optional: a governor on Unichain Sepolia for the cross-chain demo)
contract WireReactive is Script {
    uint256 constant BASE_SEPOLIA = 84532;
    uint256 constant UNICHAIN_SEPOLIA = 1301;
    uint256 constant VOTECAST = uint256(keccak256("VoteCast(address,uint256,uint8,uint256,string)"));
    uint256 constant DONE = uint256(keccak256("Done(address,address,bytes32)"));
    uint256 constant APPROVED = uint256(keccak256("Approved(uint256,address)"));
    uint256 constant PROPOSED = uint256(keccak256("Proposed(uint256,address,string)"));

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        MeltReactive r = MeltReactive(payable(vm.envAddress("MELT_REACTIVE")));
        vm.startBroadcast(pk);
        r.setVault(BASE_SEPOLIA, vm.envAddress("MELT_VAULT"));
        r.addSource(BASE_SEPOLIA, vm.envAddress("MOCK_GOVERNOR"), VOTECAST);
        r.addSource(BASE_SEPOLIA, vm.envAddress("PROOF_OF_DONE"), DONE);
        r.addSource(BASE_SEPOLIA, vm.envAddress("MOCK_MULTISIG"), APPROVED);
        r.addSource(BASE_SEPOLIA, vm.envAddress("MOCK_MULTISIG"), PROPOSED);
        address uniGov = vm.envOr("UNICHAIN_GOVERNOR", address(0));
        if (uniGov != address(0)) r.addSource(UNICHAIN_SEPOLIA, uniGov, VOTECAST);
        vm.stopBroadcast();
    }
}
