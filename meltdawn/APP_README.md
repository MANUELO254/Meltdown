# MeltDawn frontend

Vite + React + TypeScript, wagmi + viem. Connects MetaMask to Base Sepolia and
talks to the deployed MeltVault.

## Install

    npm install
    npm install wagmi viem @tanstack/react-query
    npm run dev

## What's here

    src/lib/contracts.ts    addresses + ABIs (event topics derived at load, never hardcoded)
    src/lib/presets.ts      the four melt presets — mirrors src/Presets.sol
    src/lib/melt.ts         MeltMath.melted in TypeScript, plus USDC formatting
    src/hooks/useCommitments.ts   reads nextId then multicalls commitments(id)
    src/components/Header.tsx         MeltDawn wordmark + waxing-moon logo, wallet
    src/components/CreateScreen.tsx   the pledge letter, wax seal, coin paperweight
    src/components/HeatDial.tsx       metal knob + heat arc (Long / Normal / Urgent)
    src/components/IceBlock.tsx       the stake frozen in ice; drip speed follows the dial
    src/components/CommitmentsScreen.tsx  live pledges, claim bar, receipts
    src/components/LavaLamp.tsx       stake as lava; siphon drains each melt step into a vial
    src/components/Odometer.tsx       rolling countdown to the next melt step
    src/styles.css                    the whole Round 2 design

The melt figure counts up locally every second using the same formula as the
contract, and the real values are re-read every 8 seconds. The contract stays
the source of truth.

## Demo path

1. Connect MetaMask, switch to Base Sepolia.
2. Create: 2 USDC, "2 min", Demo speed. Approve, then Stake.
3. Commitments: watch the jar drain and the tray fill.
4. Press Vote now. Reactive relays the vote; within a minute the card closes
   and the refund appears as claimable.
5. Claim it.

If "Vote now" reverts with `voted`, press New proposal first — MockGovernor
allows one vote per proposal per address.

## Duel and Signer bond

Both are pacts: everyone stakes the same amount, melt goes into a shared pot, and
the first to finish takes it (later melt is split among finishers).

- The creator lists the members; creating costs nothing. Each member, creator
  included, then stakes to join. Share the invite link (`?tab=duel&pact=N`).
- If not everyone joins before the deadline, the pact is called off and every
  stake is refunded (press "call it off" once melting would have started).
- The app tells duels from bonds by the pact's `cause` (two burn addresses).

**Duel** task: vote on the governor. Works with the deployed contracts as-is.

**Signer bond** task: approve a transaction on a multisig. The step-2 multisig's
signers are throwaway keys, so deploy one with your own signers first:

    # contracts repo
    export BOND_SIGNERS=0xYou,0xSecondWallet
    forge script script/6_DeployMultisig.s.sol --rpc-url base_sepolia --broadcast
    export BOND_MULTISIG=0x…printed address…
    forge script script/7_WireMultisig.s.sol --rpc-url lasna --broadcast

    # frontend: .env.local
    VITE_MULTISIG=0x…printed address…

Restart `npm run dev` after editing .env.local.

## Write-your-own pledges and watchers

On Create, "Write my own" lets you pledge anything ("finish chapter 3") and name a
watcher's address. Sealing takes three wallet steps: approve USDC, seal, then save
your words to the Declarations contract so your watcher can see them.

The task is ProofOfDone's `Done(you, watcher, fingerprint)`, where the fingerprint is
`keccak256(abi.encode(you, keccak256(words), salt))`. Only your watcher confirming
your exact words counts. You can't confirm your own, and the words can't change after
sealing. Your watcher opens the **Watching** tab and presses "Yes, they did it".

Setup, once:

    # contracts repo
    forge script script/8_DeployDeclarations.s.sol --rpc-url base_sepolia --broadcast
    # frontend .env.local
    VITE_DECLARATIONS=0x…printed address…

No Reactive wiring is needed: Reactive already watches ProofOfDone (script 3).

## Write-your-own duels and bonds

A duel or bond can be about anything: "whoever finishes chapter 3 first", "everyone
submits their quarterly report". The creator names a referee outside the pact (members
can't judge each other fairly: confirming someone gives away your share of the melt).
Each member's task is ProofOfDone's `Done(member, referee, fingerprint)`, with a
fingerprint per member, so confirming one person can't close another's stake. The
referee confirms people one by one on the Watching tab.

Setup, once:

    # contracts repo
    forge script script/9_DeployPactDeclarations.s.sol --rpc-url base_sepolia --broadcast
    # frontend .env.local
    VITE_PACT_DECLARATIONS=0x…printed address…
