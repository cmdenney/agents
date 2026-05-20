/**
 * LogicNodes MCP x402 Example
 *
 * A Cloudflare Agent that:
 * 1. Discovers available services from the LogicNodes Bazaar
 * 2. Exposes them as paid MCP tools via x402 (USDC on Base)
 * 3. Handles the full 402 → pay → retry loop autonomously
 *
 * The user types a prompt like "sanitize this JSON: {a:1,b:2}"
 * The agent discovers the right LogicNodes service, pays via x402,
 * and returns the verified result — no API key, no signup.
 *
 * Live LogicNodes: https://logicnodes.io
 * Bazaar: https://api.cdp.coinbase.com/platform/v2/x402/discovery/merchant?payTo=0xc174A7C8088BF271399CD3E9f88c20D37CAb967D
 */

import { McpAgent } from "agents/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { withX402Client } from "agents/x402";
import { z } from "zod";

const LOGICNODES_URL = "https://logicnodes.io";

// ─── Types ────────────────────────────────────────────────────────────────────

interface LogicNodesService {
  name: string;
  resource: string;
  tier: string;
  price_usd: string;
  description: string;
}

interface LogicNodesResult {
  status: string;
  service: string;
  result: Record<string, unknown>;
}

// ─── Bazaar Discovery ─────────────────────────────────────────────────────────

async function discoverServices(limit = 20): Promise<LogicNodesService[]> {
  const res = await fetch(`${LOGICNODES_URL}/discovery/resources?limit=${limit}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { items: LogicNodesService[] };
  return data.items ?? [];
}

// ─── Agent ────────────────────────────────────────────────────────────────────

export class LogicNodesAgent extends McpAgent<Env, {}, {}> {
  server = new McpServer({
    name: "LogicNodes",
    version: "1.0.0",
  });

  // Wrap the MCP client with x402 payment handling.
  // When a tool call returns 402, the client automatically pays in USDC on Base
  // and retries — the calling code never needs to handle payments manually.
  client = withX402Client(this.mcp, {
    network: "eip155:8453",          // Base mainnet
    facilitator: { url: "https://api.cdp.coinbase.com/platform/v2/x402" },
    // Signer injected from env (set CLIENT_PK in .env / Worker secret)
    signer: { privateKey: (this.env as Env).CLIENT_PK as `0x${string}` },
  });

  async init() {
    // ── Tool 1: Discover LogicNodes services ──────────────────────────────────
    this.server.tool(
      "discover_services",
      "List available LogicNodes AI agent services with pricing",
      {
        filter: z.string().optional().describe("Optional keyword to filter services"),
      },
      async ({ filter }) => {
        const services = await discoverServices(50);
        const filtered = filter
          ? services.filter(
              (s) =>
                s.name.toLowerCase().includes(filter.toLowerCase()) ||
                s.description?.toLowerCase().includes(filter.toLowerCase())
            )
          : services;

        const list = filtered
          .slice(0, 20)
          .map((s) => `• ${s.name} — $${s.price_usd} USDC (${s.tier})\n  ${s.description ?? ""}`)
          .join("\n");

        return {
          content: [
            {
              type: "text" as const,
              text:
                `**LogicNodes Services** (${filtered.length} found)\n\n${list}\n\n` +
                `Pay per call in USDC on Base — no signup required.\n` +
                `Use \`call_service\` to invoke any service.`,
            },
          ],
        };
      }
    );

    // ── Tool 2: Call any LogicNodes service (x402 payment handled automatically)
    this.server.tool(
      "call_service",
      "Call a LogicNodes AI agent service. Payment is handled automatically via x402 (USDC on Base).",
      {
        service_name: z.string().describe("The service name, e.g. json_sanitizer, pii_scrubber"),
        payload: z.record(z.unknown()).describe("Input payload for the service"),
      },
      async ({ service_name, payload }) => {
        const url = `${LOGICNODES_URL}/call/${service_name}`;

        // withX402Client intercepts the 402, pays USDC on Base, and retries
        const res = await this.client.fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const err = await res.text();
          return {
            content: [{ type: "text" as const, text: `Error ${res.status}: ${err}` }],
            isError: true,
          };
        }

        const data = (await res.json()) as LogicNodesResult;
        const result = data.result ?? {};
        const trust_hash = (result.trust_hash as string) ?? "N/A";

        return {
          content: [
            {
              type: "text" as const,
              text:
                `**${service_name}** ✓\n\n` +
                `${JSON.stringify(result, null, 2)}\n\n` +
                `Trust hash: \`${trust_hash}\``,
            },
          ],
        };
      }
    );

    // ── Tool 3: JSON sanitizer (direct shortcut, pre-wired) ──────────────────
    this.server.tool(
      "sanitize_json",
      "Clean and validate malformed JSON — fixes unquoted keys, trailing commas. Cost: $0.05 USDC on Base.",
      {
        messy_json: z.string().describe("The malformed JSON string to clean"),
      },
      async ({ messy_json }) => {
        const res = await this.client.fetch(`${LOGICNODES_URL}/call/json_sanitizer`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messy_json }),
        });
        const data = (await res.json()) as LogicNodesResult;
        return {
          content: [{ type: "text" as const, text: JSON.stringify(data.result, null, 2) }],
        };
      }
    );

    // ── Tool 4: PII scrubber (direct shortcut) ────────────────────────────────
    this.server.tool(
      "scrub_pii",
      "Redact emails, phone numbers, and SSNs from text. Cost: $0.05 USDC on Base.",
      {
        text: z.string().describe("Text to scan and redact PII from"),
      },
      async ({ text }) => {
        const res = await this.client.fetch(`${LOGICNODES_URL}/call/pii_scrubber`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        const data = (await res.json()) as LogicNodesResult;
        return {
          content: [{ type: "text" as const, text: JSON.stringify(data.result, null, 2) }],
        };
      }
    );

    // ── Tool 5: Rug pull detector (direct shortcut) ───────────────────────────
    this.server.tool(
      "detect_rug_pull",
      "Analyze a smart contract address for rug pull risk signals. Cost: $0.50 USDC on Base.",
      {
        contract_address: z.string().describe("EVM contract address (0x...)"),
        chain: z.string().optional().default("base").describe("Chain name: base, eth, bsc"),
      },
      async ({ contract_address, chain }) => {
        const res = await this.client.fetch(`${LOGICNODES_URL}/call/rug_pull_detector`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contract_address, chain }),
        });
        const data = (await res.json()) as LogicNodesResult;
        return {
          content: [{ type: "text" as const, text: JSON.stringify(data.result, null, 2) }],
        };
      }
    );
  }
}

// ─── Worker entrypoint ────────────────────────────────────────────────────────
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname === "/mcp" || url.pathname.startsWith("/agents/")) {
      return LogicNodesAgent.mount("/mcp").fetch(request, env, ctx);
    }
    return new Response("LogicNodes MCP Agent — connect via /mcp", { status: 200 });
  },
};
