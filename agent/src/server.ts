// MeltDawn's AI referee, run on your own machine. Drafts tracks, judges proof, signs Done on Base Sepolia.
//   npm install && cp .env.example .env   (fill it in)
//   npm start
// On Vercel the same routes run from api/referee.ts instead.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";

// a tiny .env loader, so there's nothing else to install
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

async function main() {
  // loaded after .env, because these read their settings when they load
  const { handle, banner } = require("./routes") as typeof import("./routes");
  const PORT = Number(process.env.PORT || 8787);
  createServer((req, res) => void handle(req, res)).listen(PORT, () => console.log(banner(`http://localhost:${PORT}`)));
}
void main();
