# Meltdown

**Stake on a task. After the deadline, your stake melts every period until the chain sees you did it.**

Built for the Reactive Omni Buildathon (Set It and Forget It · Every Second Counts · Reactive Meets AI).

- **Event-verified.** A task is an on-chain event that names you: a vote, a multisig approval, a referee's attestation. Reactive watches for it, so there is no photo, no AI judge, no oracle.
- **A stake that melts, not one that snaps.** Melt accrues per period after the deadline, capped (50% by default), and milestones slow it.
- **Built for people who make each other wait.** Duels and pacts: everyone melts into a pot, the first to finish takes it, and later melt goes to whoever already finished. A multisig's slow signer pays the signers who already signed.

## How it works

```
you act on an origin chain ──event──▶ MeltReactive (Reactive Lasna) ──callback──▶ proxy ──▶ MeltVault (Base Sepolia)
cron tick on Lasna ─────────────────▶ MeltReactive (if anything open) ──callback──▶ proxy ──▶ MeltVault.onTick
```

| Contract | Chain | Role |
| --- | --- | --- |
| `MeltVault` | Base Sepolia | Stakes, melt math, solos and pacts, pull payments. No admin. |
| `MeltReactive` | Reactive Lasna | Cron clock, open counter, relays task events to the vault. |
| `MeltMath` | library | `melted(t)`: a pure function of time, so missed ticks never change what is owed. |
| `ProofOfDone` | any | Referee attestations for off-chain tasks (trusted path, labelled as such). |
| `mocks/*` | testnet | OpenZeppelin-compatible `VoteCast` governor, a minimal multisig, test USDC. |

The melt at time `t`:

```
M(t) = min( cap × S,  r_eff × S × floor((t − (deadline + grace)) / period) )
r_eff = r × (1 − milestonesHit / milestonesTotal)
```

## Run the tests

```bash
git init   # forge install needs a git repository
forge install foundry-rs/forge-std Reactive-Network/reactive-lib-omni
forge test
```

22 tests, including fuzzing that a duel conserves money for any timing and that melt never exceeds the cap. The suite etches a mock of the Reactive system contract at `0x8888…8888` that also plays the callback proxy, so each test runs the full path: event → `react()` → callback → vault.

## Deploy (testnet)

Copy `.env.example` to `.env`, then:

```bash
# 1. Reactive Lasna (needs REACT for fees)
forge script script/1_DeployReactive.s.sol --rpc-url lasna --broadcast
# 2. Base Sepolia (needs ETH; the vault keeps some to pay callback fees)
forge script script/2_DeployBase.s.sol --rpc-url base_sepolia --broadcast
# 3. Back on Lasna: point at the vault and register task sources
forge script script/3_WireReactive.s.sol --rpc-url lasna --broadcast
```

Order matters: the vault's constructor needs the reactive contract's address, and the reactive contract learns the vault's address afterwards through `setVault`.

## Known limitations

- **Reactive outage:** completions only arrive through Reactive; if it stalls, melting continues (bounded by the cap). `poke()` and `settle()` keep money moving without Reactive, but cannot mark tasks done.
- **Events just before creation** can still be relayed after it and count.
- **Vote tasks** mean "vote on this governor": OpenZeppelin's `VoteCast` does not index the proposal id.
- **Unverified on live network:** the tests mock Reactive's system contract. Two things to confirm on Lasna first: that `subscribe` works outside the constructor (`setVault`, `addSource`), and that cron events from `0x…fffFfF` reach Omni contracts.
- **Not audited.** Testnet only.

## Deployed (testnet)

| Contract | Network | Address |
| --- | --- | --- |
| MeltReactive | Reactive Lasna | `0xb74c56431c49676466055fF3eDBf952703e93c39` |
| MeltVault | Base Sepolia | `0xE50f774af75a834d29c1926d0B45fE0697754C5A` |
| MockGovernor | Base Sepolia | `0xf849f30E1B46F3887995C69C1B3EE546736CCF41` |
| ProofOfDone | Base Sepolia | `0x704D6Fb0051B84D79440A2A1d313466e5620876A` |
| MockMultisig | Base Sepolia | `0x2c37CDd1CAbeE17bf28c6775b436D07797b4Ed58` |
| USDC (Circle) | Base Sepolia | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |

Live round trip, proven on these contracts: stake 2 USDC, melt 0.8 over four minutes, vote on the governor, Reactive relays it, the vault completes and refunds 1.2 USDC.

## Signer bond multisig (Base Sepolia)

`0x60aabE8A0742E77DbF5Dfd0f2FBcDcF065a96e1D`: signers are the two demo wallets; Reactive watches its `Approved` events (scripts 6 and 7).

## Frontend: MeltDawn

The app lives in `meltdawn/` (Vite + React + wagmi). Screens: Create, Commitments, Duel, Signer bond.

    cd meltdawn
    npm install
    echo "VITE_MULTISIG=0x60aabE8A0742E77DbF5Dfd0f2FBcDcF065a96e1D" > .env.local
    npm run dev

See `meltdawn/APP_README.md` for details.
