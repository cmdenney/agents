interface Env {
  LOGICNODES_AGENT: DurableObjectNamespace;
  // Private key for signing x402 payments (USDC on Base)
  // Set via: wrangler secret put CLIENT_PK
  CLIENT_PK: string;
}
