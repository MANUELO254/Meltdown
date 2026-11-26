// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Script, console2} from "forge-std/Script.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {MeltVault} from "../src/MeltVault.sol";
import {ProofOfDone} from "../src/ProofOfDone.sol";
import {MockGovernor} from "../src/mocks/MockGovernor.sol";
import {MockMultisig} from "../src/mocks/MockMultisig.sol";

/// @notice Step 2, on Base Sepolia:
///   forge script script/2_DeployBase.s.sol --rpc-url base_sepolia --broadcast
/// Env: PRIVATE_KEY, MELT_REACTIVE (from step 1), SIGNER_2, SIGNER_3 (demo multisig signers),
///      CALLBACK_FUNDING (wei, optional)
/// Stakes use Circle's real test USDC on Base Sepolia (no mock token). Get some at
/// https://faucet.circle.com (choose Base Sepolia) before creating a commitment.
contract DeployBase is Script {
    address constant BASE_SEPOLIA_PROXY = 0x476F44b11F5C942c58f4c8E3d0300E5710743585;
    address constant BASE_SEPOLIA_USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address reactive = vm.envAddress("MELT_REACTIVE");
        uint256 funding = vm.envOr("CALLBACK_FUNDING", uint256(0.02 ether));

        vm.startBroadcast(pk);
        MockGovernor gov = new MockGovernor();
        gov.propose("Demo: fund the grants round");
        ProofOfDone pod = new ProofOfDone();

        address[] memory signers = new address[](3);
        signers[0] = deployer;
        signers[1] = vm.envAddress("SIGNER_2");
        signers[2] = vm.envAddress("SIGNER_3");
        MockMultisig safe = new MockMultisig(signers, 3);

        MeltVault vault = new MeltVault{value: funding}(IPayable(payable(BASE_SEPOLIA_PROXY)), reactive);
        vm.stopBroadcast();

        console2.log("USDC (Circle):", BASE_SEPOLIA_USDC);
        console2.log("MockGovernor:", address(gov));
        console2.log("ProofOfDone: ", address(pod));
        console2.log("MockMultisig:", address(safe));
        console2.log("MeltVault:   ", address(vault));
    }
}
