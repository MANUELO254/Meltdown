import { toEventSelector } from "viem";

// Deployed on Base Sepolia (chain 84532). Override any of these in .env.local if you redeploy.
const env = import.meta.env as Record<string, string | undefined>;

export const VAULT = (env.VITE_VAULT ??
  "0xE50f774af75a834d29c1926d0B45fE0697754C5A") as `0x${string}`;
export const USDC = (env.VITE_USDC ??
  "0x036CbD53842c5426634e7929541eC2318f3dCF7e") as `0x${string}`;
export const GOVERNOR = (env.VITE_GOVERNOR ??
  "0xf849f30E1B46F3887995C69C1B3EE546736CCF41") as `0x${string}`;
export const PROOF_OF_DONE = (env.VITE_PROOF_OF_DONE ??
  "0x704D6Fb0051B84D79440A2A1d313466e5620876A") as `0x${string}`;

/** The multisig a Signer Bond watches. Deploy one with your own signers (script 6) and set VITE_MULTISIG. */
export const MULTISIG = (env.VITE_MULTISIG ??
  "0x2c37CDd1CAbeE17bf28c6775b436D07797b4Ed58") as `0x${string}`;

/** Free-text pledges keep their words and watcher here (contracts repo, script 8). Unset = feature off. */
export const DECLARATIONS = (env.VITE_DECLARATIONS ?? "") as `0x${string}` | "";

/** Write-your-own duels and bonds keep their goal and referee here (contracts repo, script 9). Unset = feature off. */
export const PACT_DECLARATIONS = (env.VITE_PACT_DECLARATIONS ?? "") as `0x${string}` | "";

/** Melted stake goes here. Must not be the staker. */
export const SINK = "0x000000000000000000000000000000000000dEaD" as `0x${string}`;

/** MeltVault.ANY — the wildcard for a topic slot (same value as REACTIVE_IGNORE). */
export const ANY =
  0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313adn;

/** Event topics the vault matches on. Derived at load, so they can never drift. */
export const VOTECAST = BigInt(
  toEventSelector("VoteCast(address,uint256,uint8,uint256,string)"),
);
export const DONE = BigInt(toEventSelector("Done(address,address,bytes32)"));
export const APPROVED = BigInt(toEventSelector("Approved(uint256,address)"));

/**
 * A pact's `cause` gets the pot if nobody finishes. The app uses two different burn
 * addresses so any browser can tell a duel from a signer bond by reading the pact alone.
 */
export const DUEL_CAUSE = "0x000000000000000000000000000000000000dEaD" as `0x${string}`;
export const BOND_CAUSE = "0x000000000000000000000000000000000000bEEF" as `0x${string}`;

export const CHAIN_ID = 84532;
export const EXPLORER = "https://sepolia.basescan.org";

export const vaultAbi = [
  {
    type: "function",
    name: "createSolo",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "t",
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "stake", type: "uint128" },
          { name: "rateBps", type: "uint16" },
          { name: "capBps", type: "uint16" },
          { name: "period", type: "uint32" },
          { name: "deadline", type: "uint64" },
          { name: "grace", type: "uint32" },
          { name: "expiryDelay", type: "uint32" },
        ],
      },
      { name: "sink", type: "address" },
      {
        name: "task",
        type: "tuple",
        components: [
          { name: "chainId", type: "uint256" },
          { name: "emitter", type: "address" },
          { name: "topic0", type: "uint256" },
          { name: "topic1", type: "uint256" },
          { name: "topic2", type: "uint256" },
          { name: "topic3", type: "uint256" },
        ],
      },
      {
        name: "milestones",
        type: "tuple[]",
        components: [
          { name: "chainId", type: "uint256" },
          { name: "emitter", type: "address" },
          { name: "topic0", type: "uint256" },
          { name: "topic1", type: "uint256" },
          { name: "topic2", type: "uint256" },
          { name: "topic3", type: "uint256" },
        ],
      },
    ],
    outputs: [{ name: "id", type: "uint256" }],
  },
  {
    type: "function",
    name: "commitments",
    stateMutability: "view",
    inputs: [{ name: "", type: "uint256" }],
    outputs: [
      { name: "owner", type: "address" },
      { name: "status", type: "uint8" },
      { name: "milestonesTotal", type: "uint8" },
      { name: "milestonesHit", type: "uint8" },
      { name: "milestoneMask", type: "uint8" },
      { name: "token", type: "address" },
      { name: "sink", type: "address" },
      { name: "pactId", type: "uint64" },
      { name: "bleedStart", type: "uint64" },
      { name: "expiry", type: "uint64" },
      { name: "cpTime", type: "uint64" },
      { name: "closedAt", type: "uint64" },
      { name: "stake", type: "uint128" },
      { name: "meltedPaid", type: "uint128" },
      { name: "cpMelted", type: "uint128" },
      { name: "period", type: "uint32" },
      { name: "rateBps", type: "uint16" },
      { name: "capBps", type: "uint16" },
    ],
  },
  {
    type: "function",
    name: "meltedNow",
    stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "nextId",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimable",
    stateMutability: "view",
    inputs: [
      { name: "", type: "address" },
      { name: "", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [{ name: "token", type: "address" }],
    outputs: [],
  },
  {
    type: "function",
    name: "settle",
    stateMutability: "nonpayable",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
  },
] as const;

export const erc20Abi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "", type: "address" },
      { name: "", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export const governorAbi = [
  {
    type: "function",
    name: "hasVoted",
    stateMutability: "view",
    inputs: [
      { name: "", type: "uint256" },
      { name: "", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "proposalCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "propose",
    stateMutability: "nonpayable",
    inputs: [{ name: "description", type: "string" }],
    outputs: [{ name: "id", type: "uint256" }],
  },
  {
    type: "function",
    name: "castVote",
    stateMutability: "nonpayable",
    inputs: [
      { name: "proposalId", type: "uint256" },
      { name: "support", type: "uint8" },
    ],
    outputs: [],
  },
] as const;

/** Pact functions, copied from the compiled MeltVault ABI. */
export const pactAbi = [
  {
    "type": "function",
    "name": "createPact",
    "inputs": [
      {
        "name": "t",
        "type": "tuple",
        "internalType": "struct MeltVault.Terms",
        "components": [
          {
            "name": "token",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "stake",
            "type": "uint128",
            "internalType": "uint128"
          },
          {
            "name": "rateBps",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "capBps",
            "type": "uint16",
            "internalType": "uint16"
          },
          {
            "name": "period",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "deadline",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "grace",
            "type": "uint32",
            "internalType": "uint32"
          },
          {
            "name": "expiryDelay",
            "type": "uint32",
            "internalType": "uint32"
          }
        ]
      },
      {
        "name": "cause",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "members",
        "type": "address[]",
        "internalType": "address[]"
      },
      {
        "name": "tasks",
        "type": "tuple[]",
        "internalType": "struct MeltVault.TaskSpec[]",
        "components": [
          {
            "name": "chainId",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "emitter",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "topic0",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "topic1",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "topic2",
            "type": "uint256",
            "internalType": "uint256"
          },
          {
            "name": "topic3",
            "type": "uint256",
            "internalType": "uint256"
          }
        ]
      }
    ],
    "outputs": [
      {
        "name": "pactId",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "joinPact",
    "inputs": [
      {
        "name": "pactId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "index",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "id",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "nextPactId",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "pact",
    "inputs": [
      {
        "name": "pactId",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "p",
        "type": "tuple",
        "internalType": "struct MeltVault.Pact",
        "components": [
          {
            "name": "creator",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "cause",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "status",
            "type": "uint8",
            "internalType": "enum MeltVault.PactStatus"
          },
          {
            "name": "size",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "joined",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "doneCount",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "closedCount",
            "type": "uint8",
            "internalType": "uint8"
          },
          {
            "name": "pot",
            "type": "uint128",
            "internalType": "uint128"
          },
          {
            "name": "terms",
            "type": "tuple",
            "internalType": "struct MeltVault.Terms",
            "components": [
              {
                "name": "token",
                "type": "address",
                "internalType": "address"
              },
              {
                "name": "stake",
                "type": "uint128",
                "internalType": "uint128"
              },
              {
                "name": "rateBps",
                "type": "uint16",
                "internalType": "uint16"
              },
              {
                "name": "capBps",
                "type": "uint16",
                "internalType": "uint16"
              },
              {
                "name": "period",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "deadline",
                "type": "uint64",
                "internalType": "uint64"
              },
              {
                "name": "grace",
                "type": "uint32",
                "internalType": "uint32"
              },
              {
                "name": "expiryDelay",
                "type": "uint32",
                "internalType": "uint32"
              }
            ]
          }
        ]
      },
      {
        "name": "members",
        "type": "address[]",
        "internalType": "address[]"
      },
      {
        "name": "ids",
        "type": "uint256[]",
        "internalType": "uint256[]"
      }
    ],
    "stateMutability": "view"
  }
] as const;

export const multisigAbi = [
  { type: "function", name: "txCount", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] },
  { type: "function", name: "isSigner", stateMutability: "view", inputs: [{ name: "", type: "address" }], outputs: [{ name: "", type: "bool" }] },
  {
    type: "function",
    name: "approvedBy",
    stateMutability: "view",
    inputs: [
      { name: "", type: "uint256" },
      { name: "", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  { type: "function", name: "executed", stateMutability: "view", inputs: [{ name: "", type: "uint256" }], outputs: [{ name: "", type: "bool" }] },
  { type: "function", name: "propose", stateMutability: "nonpayable", inputs: [{ name: "description", type: "string" }], outputs: [{ name: "txId", type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "txId", type: "uint256" }], outputs: [] },
] as const;

/** Declarations: the words of a free-text pledge and its watcher. */
export const declarationsAbi = [
  {
    "type": "function",
    "name": "declarationOf",
    "inputs": [
      {
        "name": "commitmentId",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "tuple",
        "internalType": "struct Declarations.Declaration",
        "components": [
          {
            "name": "doer",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "watcher",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "taskRef",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "salt",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "declaredAt",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "text",
            "type": "string",
            "internalType": "string"
          }
        ]
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "declare",
    "inputs": [
      {
        "name": "commitmentId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "watcher",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "salt",
        "type": "bytes32",
        "internalType": "bytes32"
      },
      {
        "name": "text",
        "type": "string",
        "internalType": "string"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "taskRef",
    "inputs": [
      {
        "name": "doer",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "text",
        "type": "string",
        "internalType": "string"
      },
      {
        "name": "salt",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "pure"
  },
  {
    "type": "function",
    "name": "watching",
    "inputs": [
      {
        "name": "watcher",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256[]",
        "internalType": "uint256[]"
      }
    ],
    "stateMutability": "view"
  }
] as const;

export const commitmentCreatedAbi = [
  {
    "type": "event",
    "name": "CommitmentCreated",
    "inputs": [
      {
        "name": "id",
        "type": "uint256",
        "indexed": true,
        "internalType": "uint256"
      },
      {
        "name": "owner",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "pactId",
        "type": "uint256",
        "indexed": true,
        "internalType": "uint256"
      },
      {
        "name": "token",
        "type": "address",
        "indexed": false,
        "internalType": "address"
      },
      {
        "name": "stake",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      },
      {
        "name": "deadline",
        "type": "uint64",
        "indexed": false,
        "internalType": "uint64"
      }
    ],
    "anonymous": false
  }
] as const;

export const proofOfDoneAbi = [
  {
    type: "function",
    name: "attest",
    stateMutability: "nonpayable",
    inputs: [
      { name: "doer", type: "address" },
      { name: "taskRef", type: "bytes32" },
    ],
    outputs: [],
  },
] as const;

/** PactDeclarations: the goal of a write-your-own duel or bond, and its referee. */
export const pactDeclarationsAbi = [
  {
    "type": "function",
    "name": "declarationOf",
    "inputs": [
      {
        "name": "pactId",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "tuple",
        "internalType": "struct PactDeclarations.Declaration",
        "components": [
          {
            "name": "creator",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "referee",
            "type": "address",
            "internalType": "address"
          },
          {
            "name": "salt",
            "type": "bytes32",
            "internalType": "bytes32"
          },
          {
            "name": "declaredAt",
            "type": "uint64",
            "internalType": "uint64"
          },
          {
            "name": "text",
            "type": "string",
            "internalType": "string"
          }
        ]
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "declare",
    "inputs": [
      {
        "name": "pactId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "referee",
        "type": "address",
        "internalType": "address"
      },
      {
        "name": "salt",
        "type": "bytes32",
        "internalType": "bytes32"
      },
      {
        "name": "text",
        "type": "string",
        "internalType": "string"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "memberTaskRef",
    "inputs": [
      {
        "name": "pactId",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "member",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bytes32",
        "internalType": "bytes32"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "refereeing",
    "inputs": [
      {
        "name": "referee",
        "type": "address",
        "internalType": "address"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "uint256[]",
        "internalType": "uint256[]"
      }
    ],
    "stateMutability": "view"
  }
] as const;

export const pactCreatedAbi = [
  {
    "type": "event",
    "name": "PactCreated",
    "inputs": [
      {
        "name": "pactId",
        "type": "uint256",
        "indexed": true,
        "internalType": "uint256"
      },
      {
        "name": "creator",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "size",
        "type": "uint8",
        "indexed": false,
        "internalType": "uint8"
      },
      {
        "name": "cause",
        "type": "address",
        "indexed": false,
        "internalType": "address"
      }
    ],
    "anonymous": false
  }
] as const;
