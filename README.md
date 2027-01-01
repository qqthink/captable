# CAP TABLE — Series 01

**Live:** https://qqthink.github.io/captable/  
**Repo:** https://github.com/qqthink/captable

**Put your name on the AI cap table.** A fully static, all-English, wallet-connected AI-equity inscription site on Solana. No account, no email, no password, no server, no custody.

## What it does

- Direct wallet connect: Phantom, Solflare, or Backpack. No signup. The wallet signature is the login.
- One ticket = **0.25 SOL**, paid directly to the treasury in the same transaction as the inscription. Up to 3 inscriptions per transaction.
- The draw: `seed = SHA-256(blockhash | wallet | index)` (first 16 hex). The first two bytes pick the equity bucket; the next four bytes drive a triangular draw between **60 and 100 share units** with mode and mean **80**. The seed is written into the memo and can be recomputed by anyone.
- Assets: **GOOGL 35%**, **SPCX 35%**, **CLAUDE 30%**. Reference marks are Series 01 desk marks, not live quotes. 1 share unit = 1/1,000 of a whole share.
- The inscription: one compact JSON memo per certificate, written through the Solana SPL Memo program. It records holder name, asset, units, seed, timestamp, and maturity (T+90 days).
- Certificate UI: live certificate with a unique seal derived from the seed, holder name, serial, and maturity date.
- Live register: reads the treasury's recent transaction history, filters for `"p":"captable"` memos, and renders the ledger. Falls back to `genesis.json` if RPC is unavailable.
- Verification tool: paste a 16-hex seed from any memo to recompute the asset and units.

## On-chain format

Transaction: `SystemProgram.transfer` (ticket SOL to treasury) + one `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` instruction per inscription.

Memo JSON example:

```json
{"p":"captable","v":1,"h":"PATRON ZERO","a":"GOOGL","u":71,"s":"ff0029ee0fc3d83c","t":1798792905,"m":1806573705}
```

Genesis mints include `"g":1`.

## Treasury

`GuAd2GefmvUjSQfPMkhDkKaH6fbamFYFHUS85LzhgNhp`

The desk / treasury is the only address that receives SOL. The site never asks for a seed phrase or private key.

## Files

- `site/index.html`, `site/styles.css`, `site/fonts.css`, `site/fonts/*` — UI.
- `site/app.js` — wallet detection, transaction build, draw, memo, register, certificate.
- `site/vendor/shims.iife.min.js`, `site/vendor/web3.iife.min.js` — browser Buffer shim and `@solana/web3.js` bundle.
- `site/genesis.json` — fallback register entry for the first inscription.
- `site/og.png`, `site/favicon.svg` — social and tab assets.
- Workspace scripts (not deployed): `scripts/mint-genesis.cjs`, `scripts/setup-buyer.cjs`, `scripts/mock-mint.mjs`, `scripts/serve.mjs`.

## Run locally

From the workspace root:

```bash
node p228_lastprompt/scripts/serve.mjs 8899
# open http://127.0.0.1:8899/
```

The site is static; any static host works. For GitHub Pages, publish the contents of `site/` as the repository root.

## Config

Edit `CONFIG` at the top of `site/app.js`:

- `treasury` — SOL destination.
- `ticketSol`, `maxQty` — ticket price and per-tx limit.
- `assets` — names, reference marks, draw weights.
- `minUnits`, `modeUnits`, `maxUnits` — draw shape.
- `rpcUrls` — public RPC endpoints. The browser must be able to reach them with CORS. `solana-rpc.publicnode.com` is the primary; `solana-mainnet.gateway.tatum.io` is a fallback.
- `solPrice` — fetched from CoinGecko, fallback $60.

## First live inscriptions

- Genesis (desk): `4xAUQoeKPd8apgxwr78aybHwSupF62e8P9xj1K18ynBhDWXvPAZfCHGsRcVAyA3C7Q5CWkzTdeGpPYbhh7DXWi4r` — CLAUDE, 74 units, holder THE DESK. https://solscan.io/tx/4xAUQoeKPd8apgxwr78aybHwSupF62e8P9xj1K18ynBhDWXvPAZfCHGsRcVAyA3C7Q5CWkzTdeGpPYbhh7DXWi4r
- First public test (buyer `EfET…p4Lt`): `5wgqFajHC7BAfgpFzcz9oXC9VCLkv3d4tWm4XEtcCF5c9vGm9Eru5fTzTftRbLYT3wtDgVfArd12AXuzY7ZZYL7Z` — GOOGL, 71 units, holder PATRON ZERO. https://solscan.io/tx/5wgqFajHC7BAfgpFzcz9oXC9VCLkv3d4tWm4XEtcCF5c9vGm9Eru5fTzTftRbLYT3wtDgVfArd12AXuzY7ZZYL7Z

## Important boundaries and risks

- **Prototype.** The on-chain artifact is the inscription, the SOL payment, the draw, the certificate, and the register. The actual stock purchase, covered-call execution, brokerage settlement, and redemption are **off-chain desk operations** and are not automated by this repo.
- **Securities/legal.** Stock-linked claims and public token/inscription sales are regulated in many jurisdictions. Nothing here is legal, tax, or investment advice, or an offer to sell securities. Get local legal advice before taking real money.
- **Draw v1 is blockhash-seeded.** The blockhash is known at signing, so a patient signer can wait for a favorable block. Series 02 should move to a VRF or commit-reveal scheme.
- **Reference marks are desk marks**, not live quotes. The 20-unit spread is the desk's call collateral, not a separate fee. It is not downside protection.
- **No registration, no email, no KYC on the site.** The wallet is the only identity. Redemption may require eligibility/KYC by the desk.
- **Do not reuse the genesis wallet key** in any deployed site. The site only needs public addresses.
- This is an art-finance experiment; only spend what you can afford to lose.

## Better ideas baked into this version

1. **Bearer certificate, not an account.** The memo itself is the receipt; no login database to leak.
2. **The 20% is the hedge, not a hidden fee.** The desk buys the 100-unit block, keeps the average 20 units as covered-call collateral, and writes the 90-day call. The ticket is priced near the mean draw.
3. **Verifiable draw at signing.** The seed is in the memo and recomputable from the blockhash; a built-in checker proves it.
4. **Fractional share units.** 1 unit = 1/1,000 share keeps a ticket at 0.25 SOL while still tying the claim to the underlying.
5. **Series structure.** `S01` in the memo leaves room for a VRF draw, auto-roll at maturity, and a transferable certificate in Series 02.
