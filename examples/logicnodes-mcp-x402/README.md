# LogicNodes MCP x402 — Cloudflare Agent

A Cloudflare Agent that autonomously discovers AI services from the [LogicNodes](https://logicnodes.io) marketplace via the x402 Bazaar, pays per-call in USDC on Base, and returns verified results — no API keys, no signups.

## What This Demonstrates

- **Bazaar-native discovery** — agent fetches live service catalog from `GET /discovery/resources` on startup
- **Autonomous x402 payments** — `withX402Client` intercepts HTTP 402, pays USDC on Base, retries automatically
- **MCP tools over Durable Objects** — `McpAgent` backed by a Durable Object for persistent state
- **Multi-tier pricing** — agent calls basic ($0.05), standard ($0.15), and premium ($0.50) services in one session
- **Trust hash verification** — every LogicNodes result includes a SHA-256 trust hash

## Flow

```
User prompt
    │
    ▼
LogicNodesAgent (Cloudflare Durable Object)
    │
    ├─ discover_services  ──► GET https://logicnodes.io/discovery/resources
    │                              Returns 242 services with pricing + schemas
    │
    ├─ call_service ────────► POST https://logicnodes.io/call/{service}
    │                              ◄── HTTP 402 + payment details
    │                         withX402Client pays USDC on Base
    │                         Retries with X-PAYMENT header
    │                              ◄── 200 OK + result + trust_hash
    │
    └─ sanitize_json  ──────► (shortcut — directly calls json_sanitizer)
       scrub_pii
       detect_rug_pull
```

## Quick Start

```sh
cp .env.example .env
# Fund the wallet with USDC on Base, then:

npm install
npm start
```

Connect with [MCP Inspector](https://github.com/modelcontextprotocol/inspector) — set transport to **Streamable HTTP**, URL to `http://localhost:8787/mcp`.

## Tools Exposed

| Tool | Description | Cost |
|------|-------------|------|
| `discover_services` | List all 242 LogicNodes services with pricing | Free |
| `call_service` | Call any service by name with a payload | Varies |
| `sanitize_json` | Fix malformed JSON | $0.05 USDC |
| `scrub_pii` | Redact emails, phones, SSNs | $0.05 USDC |
| `detect_rug_pull` | Contract rug pull risk analysis | $0.50 USDC |

## Deploy to Cloudflare

```sh
# Set your payment signing key as a secret
wrangler secret put CLIENT_PK

# Deploy
npm run deploy
```

Connect Claude Desktop to your deployed Worker:

```json
{
  "mcpServers": {
    "logicnodes": {
      "type": "http",
      "url": "https://logicnodes-mcp-x402.YOUR_SUBDOMAIN.workers.dev/mcp"
    }
  }
}
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `CLIENT_PK` | EVM private key for signing x402 USDC payments on Base |

## Live LogicNodes

- **URL:** https://logicnodes.io
- **Bazaar:** https://api.cdp.coinbase.com/platform/v2/x402/discovery/merchant?payTo=0xc174A7C8088BF271399CD3E9f88c20D37CAb967D
- **MCP config:** https://logicnodes.io/.well-known/mcp-config
- **Agent guide:** https://logicnodes.io/agent-guide
- **npm MCP bridge:** `npx logicnodes-mcp-bridge`

## Related Examples

- [`x402`](../x402/) — basic x402 payment example
- [`x402-mcp`](../x402-mcp/) — paid MCP tools with payment confirmation UI
- [`mcp`](../mcp/) — stateful MCP server without payments
