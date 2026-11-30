// The referee as a Vercel Function. vercel.json sends every path here as ?__path=…
// Set the same settings as .env in the Vercel project (Environment Variables), and connect
// Upstash Redis from the Vercel Marketplace so tracks and verdicts are kept between requests.
import type { IncomingMessage, ServerResponse } from "node:http";
import { handle } from "../src/app";

export default async function referee(req: IncomingMessage, res: ServerResponse) {
  const path = new URL(req.url ?? "/", "http://x").searchParams.get("__path") ?? "";
  await handle(req, res, path);
}
