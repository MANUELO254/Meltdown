# MeltDawn

**Stake on a task. After the deadline, your stake melts every period until the chain sees you did it.**

Built for the Reactive Omni Buildathon (Set It and Forget It · Every Second Counts · Reactive Meets AI).

- **Event-verified.** A task is an on-chain event that names you: a vote, a multisig approval, a referee's attestation. Reactive watches for it and calls the vault back.
- **An AI referee in the live loop.** Describe a goal and a deadline; the AI referee (Gemini or Claude) drafts a track of dated checkpoints sized to the time you have, each naming the proof that counts. The track's fingerprint is sealed on-chain. Later the same referee judges your proof against exactly those steps and signs `Done` on-chain, step by step. Every passed step is a vault milestone that slows your melt; the last one stops it. See [agent/](agent/README.md).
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
| `mocks/*` | testnet | OpenZeppelin-compatible `VoteCast` governor, a minimal multisig. Stakes use Circle's test USDC on Base Sepolia. |

The melt at time `t`:

```
M(t) = min( cap × S,  r_eff × S × floor((t − (deadline + grace)) / period) )
r_eff = r × (1 − milestonesHit / milestonesTotal)
```

## The AI referee (Reactive Meets AI)

```
goal + deadline ──▶ the AI drafts a track (≤5 dated steps, each with a proof rule) ──▶ you edit, then seal:
   createSolo(task = Done(you, referee, taskRef), milestones = Done(you, referee, stepRef(taskRef, i)))
   Declarations.declare(text = "<goal> · track <keccak256(track)>")
proof for step i ──▶ referee service: reads the declaration on-chain, checks the stored track's hash,
   fetches the evidence (link, PDF, image, note), the AI judges it against step i
   pass ──▶ ProofOfDone.attest(you, stepRef or taskRef) ──Done event──▶ MeltReactive (Lasna) ──callback──▶ MeltVault
            milestone hit: melt rate cut by 1/N          last step: commitment closed as kept
```

- **No contract changes.** Steps are ordinary vault milestones (`MAX_MILESTONES = 5`) on ProofOfDone, which Reactive already watches. `test_Track_*` proves the encoding and the rate cuts.
- **Fair duels.** A duel can use the AI herald: one shared track for every racer. Steps are judged and logged off-chain; each racer's final step is signed on-chain, and the first to land takes the pot.
- **Anti-copying.** Each person's proof must contain a short code derived from their own task fingerprint, so a rival can't submit someone else's doc.
- **Trust model, stated plainly.** Like any ProofOfDone referee, the AI's key decides. What the chain guarantees: only that referee's attestation counts, the steps can't change after sealing, and every verdict is signed and logged with a fingerprint of the evidence it saw.

## Run the tests

```bash
git init   # forge install needs a git repository
forge install foundry-rs/forge-std Reactive-Network/reactive-lib-omni
forge test
```

22 tests, including fuzzing that a duel conserves money for any timing and that melt never exceeds the cap. The suite etches a mock of the Reactive system contract at `0x8888…8888` that also plays the callback proxy, so each test runs the full path: event → `react()` → callback → vault.

## Presets

| Preset | Melt | Cap reached after |
| --- | --- | --- |
| Urgent (a vote, a signature) | 2% per hour | 25 hours |
| Normal (default) | 10% per day | 5 days |
| Long goal | 15% per week | 4 weeks (15, 30, 45, then 50) |
| Demo (video only) | 10% per minute, no grace | 5 minutes |

All keep the 50% cap. Grace is one period (none for Demo), and a commitment closes as failed one period after its cap is reached. Defined in `src/Presets.sol`; the vault accepts any valid terms.

## Deploy (testnet)

Get test USDC for the staking account at https://faucet.circle.com (Base Sepolia). Token: `0x036CbD53842c5426634e7929541eC2318f3dCF7e`. Faucet amounts are small, so demo stakes are 1 to 5 USDC.


Copy `.env.example` to `.env`, then:

```bash
# 1. Reactive Lasna (needs REACT for fees)
forge script script/1_DeployReactive.s.sol --rpc-url lasna --broadcast
# 2. Base Sepolia (needs ETH; the vault keeps some to pay callback fees)
forge script script/2_DeployBase.s.sol --rpc-url base_sepolia --broadcast
# 3. Back on Lasna: point at the vault and register task sources
forge script script/3_WireReactive.s.sol --rpc-url lasna --broadcast
# 4. Base Sepolia: stake test USDC on "vote on the demo governor" (Demo preset by default)
forge script script/4_CreateDemo.s.sol --rpc-url base_sepolia --broadcast
# 5. Base Sepolia: do the task. Reactive relays the vote and the melt stops
forge script script/5_DemoVote.s.sol --rpc-url base_sepolia --broadcast
```

Steps 4 and 5 take optional env: `PRESET` (0 Urgent, 1 Normal, 2 Long, 3 Demo), `STAKE` (USDC units, default 2000000), `DEADLINE_IN` (seconds, default 120), `CAUSE`.

Order matters: the vault's constructor needs the reactive contract's address, and the reactive contract learns the vault's address afterwards through `setVault`.

## Known limitations

- **Reactive outage:** completions only arrive through Reactive; if it stalls, melting continues (bounded by the cap). `poke()` and `settle()` keep money moving without Reactive, but cannot mark tasks done.
- **Events just before creation** can still be relayed after it and count.
- **Vote tasks** mean "vote on this governor": OpenZeppelin's `VoteCast` does not index the proposal id.
- **Unverified on live network:** the tests mock Reactive's system contract. Two things to confirm on Lasna first: that `subscribe` works outside the constructor (`setVault`, `addSource`), and that cron events from `0x…fffFfF` reach Omni contracts.
- **Not audited.** Testnet only.
