# MeltDawn AI referee

A small Node service. It does three things:

1. **Drafts tracks.** `POST /draft` with a goal, notes, a deadline and the melt preset. The AI (Gemini or Claude) returns up to five dated checkpoints sized to the time available, each with a proof rule, an honest verdict (comfortable, tight, won't fit) and fixes when it won't fit. The server re-checks the arithmetic: steps are sorted, kept inside the deadline with a buffer, and capped at the vault's five milestones.
2. **Judges proof.** `POST /proof` with a pledge (or duel and member), a step number and the evidence: a link (Google Docs export automatically), a PDF, an image, a text file or a note. It reads the declaration on-chain, checks this service is the named referee, checks the stored track matches the sealed fingerprint, enforces step order, then asks the AI to judge the evidence against that one sealed step. The evidence must contain the person's proof code (`MD-xxxxxx`, from their task fingerprint).
3. **Signs on-chain.** On a pass it calls `ProofOfDone.attest`: a step's fingerprint for a solo pledge's milestones, or the task fingerprint for the last step (solo and duel). Reactive relays the `Done` event to the vault.

Every verdict is appended to `data/log/*.json` with a sha256 of the evidence and an EIP-191 signature from the referee's key.

## Run it

```bash
cd agent
npm install
cp .env.example .env
```

Then fill in `.env` (see the comments in it): an AI key, a fresh wallet for the referee, and the Declarations / PactDeclarations addresses.

**Which AI.** Put a key in `GEMINI_API_KEY` to run on Gemini's free tier (get one at https://aistudio.google.com/apikey), or in `ANTHROPIC_API_KEY` to run on Claude. With only a Gemini key it uses Gemini, picking the newest Flash model the key can use and skipping any whose free quota is zero. `AI_PROVIDER` and `AI_MODEL` override the choice. On Gemini's free tier Google may use what you send to improve its products, so keep private documents out of demo proofs. Give the referee's wallet a little Base Sepolia ETH, then:

```bash
npm start
```

The app talks to it at `VITE_AGENT_URL` (default `http://localhost:8787`).

## Endpoints

| | |
| --- | --- |
| `GET /health` | referee address, model, what's configured |
| `POST /draft` | `{ goal, notes, deadline, preset, players, tzOffset }` → steps, verdict, why, fixes |
| `POST /tracks` | `{ track }` → `{ hash }` (stores it so proofs can be judged) |
| `GET /tracks/:hash` | the stored track |
| `POST /proof` | `{ kind: "solo"\|"pact", id, member?, step, submission: { link?, file?, note? } }` → verdict entry |
| `GET /log/solo/:id`, `GET /log/pact/:id/:member` | every verdict for that person |
| `GET /progress/pact/:id` | steps cleared per racer, for the duel race screen |

`ANTHROPIC_BASE_URL` / `GEMINI_BASE_URL` can point at a proxy; `DATA_DIR` moves the JSON store.
