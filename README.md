# CAP TABLE — Series 02

**Live:** https://qqthink.github.io/captable/  
**Repo:** https://github.com/qqthink/captable

A fully static, all-English, wallet-connected AI xStock jackpot on Solana. No account, no email, no password, no server, no custody.

> **The model in one line:** 0.25 SOL buys one inscription and one draw. 80% of the ticket goes into a Prize Pool; 20% is the house fee. One in 6,000 tickets hits the jackpot and takes up to 100 real xStock shares from the pool. If the pool is short of 100 shares, the winner takes the pool's value in fractional shares.

## Why the prize is pool-backed, not a fixed 100-share promise

A 100-share QQQX jackpot is about **$66,315** at current marks. At 0.25 SOL (about $15), the desk cannot reserve 100 shares of every xStock from the first ticket. The honest structure is therefore a **progressive prize pool**:

- Every ticket sends **0.20 SOL to the pool** and **0.05 SOL to the house fee wallet**.
- The pool is the existing treasury: `GuAd2GefmvUjSQfPMkhDkKaH6fbamFYFHUS85LzhgNhp`.
- The house fee wallet is: `4mNEoWmVAYtfQFkMt34hyrMQVP3JBVTxszbhopLNfsxi` (key at `p228_lastprompt/wallet/house-keypair.json`, not deployed).
- The pool starts seeded with the desk's existing balance. It grows by 0.20 SOL per ticket and shrinks only when a jackpot is paid.
- A jackpot pays the lesser of **100 shares of the drawn xStock** and the **entire pool's value** at the draw. The current coverage is shown live in The Pool section: at the time of writing, the pool covers roughly 0.67 QQQX / 1.59 GOOGLX / 2.92 SPCXx / 3.13 ANTx shares. It reaches 100 shares of QQQX after about 5,500 tickets, and 100 shares of ANTx after about 1,200 tickets.
- There is no fixed 100-share liability, no covered call, and no promise of a fixed payout.

If you want 100 shares guaranteed from the first ticket, the desk must either pre-fund the pool (roughly $14k–$66k) or move to a raffle that only draws after the pool covers 100 shares. That is not what this build does.

## The draw

- **Ticket:** 0.25 SOL; up to 3 per transaction. One transaction pays 0.20 SOL to the pool, 0.05 SOL to the house, and writes one memo per ticket.
- **Asset:** 25% each for QQQX, GOOGLX, SPCXx, ANTx. All four are Solana xStocks issued by Backed Assets (JE) Limited, backed 1:1 by the underlying security, and restricted for US persons and other jurisdictions.
- **Jackpot:** 1 in 6,000 per ticket. No small prizes. Roughly 5,999 in 6,000 tickets are non-winning inscriptions.
- **Seed:** `SHA-256(blockhash | wallet | index)`, first 16 hex. Bytes 0–1 pick one of four xStocks (250 buckets each). Bytes 2–5, divided by 2^32, are below 1/6,000 on a jackpot ticket. The seed is written into the memo, and the built-in “Check a draw” tool recomputes it.
- **v1 caveat:** the blockhash is known at signing. Series 03 should move to a VRF.
- **Claim:** T+90 days. A winner claims shares of the drawn xStock at the live mark; the desk buys from the pool. KYC/eligibility may apply.

## xStocks used

| Token | Underlying | Solana mint | Fallback mark |
|---|---|---|---:|
| QQQX | Invesco QQQ Trust | `Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ` | $663.15 |
| GOOGLX | Alphabet Inc. | `XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN` | $281.26 |
| SPCXx | SpaceX | `Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8` | $153.38 |
| ANTx | Anthropic | `XsYzw7XHj8K2WHeoeNQVyevMmzjzXfcJ8tQ4FmdN1DL` | $142.91 |

Reference marks are fetched live from Jupiter (`lite-api.jup.ag`) and fall back to the Series 02 desk marks above. The pool coverage reads the pool balance from Solana RPC.

## On-chain format

Ticket transaction:

1. `SystemProgram.transfer` — 0.20 SOL × tickets to the pool.
2. `SystemProgram.transfer` — 0.05 SOL × tickets to the house fee wallet.
3. One `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` instruction per ticket.

Series 02 memo example:

```json
{"p":"capjack","v":2,"h":"THE DESK","a":"QQQX","w":0,"j":0,"s":"0c2f2bed09a7d74d","t":1798794568,"m":1806570568}
```

`w` is shares won (0 on a non-jackpot; a fractional or 100-share amount on a jackpot), `j` is 1 on a jackpot. Series 01 memos use `"p":"captable"` with `"u"` units; the register displays them as `SERIES 01` legacy rows.

## Live state (as of this build)

- **Funds returned to the owner wallet:** `5AzexsqeEbAprZik755S9f9X17x9jRSWeU7iiZwgpZxn` — **7.446128386 SOL** after sweeping the old pool and house fee. Old pool `GuAd2GefmvUjSQfPMkhDkKaH6fbamFYFHUS85LzhgNhp` and house wallet are now **0 SOL**.
- **Sweep tx:** `46f5BnUPAxDA2fvziiZA6aHCnzSdrkSF8n9VNAcDsBsAFEeBipFQCYmVfUMn6u4XchYsYJEy3Dp4bWybLdoest3A`.
- **Important:** the deployed site still points at the old pool (`GuAd...`) and house (`4mNE...`) addresses. Do not sell tickets until those config addresses are repointed or the site is paused.
- **House fee:** `4mNEoWmVAYtfQFkMt34hyrMQVP3JBVTxszbhopLNfsxi` — **0 SOL** after sweeping the test-ticket fee back to the main wallet. Key at `p228_lastprompt/wallet/house-keypair.json` (empty). Sweep tx: `yTrd7pjTua3MRzPu5EYP8XFSEFFzQMXnwaFv7XtnvKcqHy5FHEDHk2JLD2LpsWVqz15Tr6WrpHRHTjHogdC7bsB`.
- **Series 02 test ticket:** `4HrQafJtvevofEcLmqbxZMfBKXT34B6i4p1Z6LckCoKJFKhbMszVwCNGsY2ohfNFYLN6tFN1r8qr6jtRuyVuFwa6` — holder THE DESK, QQQX, no jackpot.
- **Series 01 legacy:** genesis `4xAUQoeKPd8apgxwr78aybHwSupF62e8P9xj1K18ynBhDWXvPAZfCHGsRcVAyA3C7Q5CWkzTdeGpPYbhh7DXWi4r` (THE DESK, CLAUDE, 74 units); test buyer `5wgqFajHC7BAfgpFzcz9oXC9VCLkv3d4tWm4XEtcCF5c9vGm9Eru5fTzTftRbLYT3wtDgVfArd12AXuzY7ZZYL7Z` (PATRON ZERO, GOOGL, 71 units). These are historical; the current mechanic is the Series 02 jackpot.

## Files

- `site/index.html`, `site/styles.css`, `site/fonts.css`, `site/fonts/*` — UI.
- `site/app.js` — wallet connect, ticket transaction, draw, prize-pool math, memo, certificate, register, live marks.
- `site/vendor/shims.iife.min.js`, `site/vendor/web3.iife.min.js` — browser Buffer shim and `@solana/web3.js` bundle.
- `site/genesis.json` — fallback register entries (Series 01 genesis + Series 02 test ticket).
- `site/og.png`, `site/favicon.svg` — social and tab assets.
- Workspace scripts (not deployed): `scripts/mock-jackpot.mjs`, `scripts/draw-check.mjs`, `scripts/serve.mjs`, `scripts/mint-genesis.cjs`.

## Run locally

From the workspace root:

```bash
node p228_lastprompt/scripts/serve.mjs 8899
# open http://127.0.0.1:8899/
```

For GitHub Pages, the contents of `site/` are the repository root.

## Config

Edit `CONFIG` at the top of `site/app.js`:

- `pool`, `house` — SOL destinations for the 80% and 20% split.
- `ticketSol`, `poolSol`, `houseSol`, `maxQty` — ticket economics.
- `jackpotOneIn`, `maxShares`, `claimDays` — odds and cap.
- `assets` — mints, fallback marks, weights.
- `rpcUrls` — public RPC endpoints. `solana-rpc.publicnode.com` is primary; `solana-mainnet.gateway.tatum.io` is a fallback with a low rate limit.

## What is real and what is not

- **Real:** direct wallet connect (no registration), SOL payment split 80/20, on-chain memo inscriptions, 1-in-6,000 draw, live marks, live prize-pool balance and coverage, certificate, register, old Series 01 entries. The mint path was tested with a mock Phantom provider signing a real mainnet transaction.
- **Not automated:** the desk buying the xStock and transferring shares to the winner. That happens off-chain at claim; the pool holds SOL. The site records the claim and the pool balance; the operator executes the share purchase and KYC. This is not a brokerage, transfer agent, or custodian.
- **Not guaranteed:** 100 shares. The cap is 100; coverage depends on the pool. Current coverage is under 4 shares per token at the time of writing.
- **Not built:** a fixed-100-share guarantee or a raffle. Both require either a much larger pre-funded pool or a different draw design.

## Risk and legal

- **Gambling:** 0.25 SOL for a 1-in-6,000 chance at a pool-backed prize is a lottery. Most jurisdictions require a gambling licence; the site is not licensed.
- **Securities:** the prize is linked to tokenized equities. Stock-linked payouts and public sales can be securities, derivatives, or both. xStocks are restricted for US persons and other jurisdictions. Get local counsel before taking real money.
- **No refunds, no yield, no secondary market** on the site. A non-winning ticket is a collectible inscription with no claim on the pool.
- **House edge:** 80% of every ticket goes to the pool; 20% to the house. In aggregate that is a 20% house edge. It is not “average 80 shares” and not an 80% refund.
- **Pool risk:** the pool is held in the desk's treasury wallet and is not a smart-contract escrow. The desk can withdraw; users must trust the operator. A production version should use an on-chain vault/multisig and audited draw.
- **Key safety:** `p228_lastprompt/wallet/house-keypair.json` is a real key for a wallet holding 0.05 SOL. Never commit it or deploy it. The site only needs public addresses.
- This is an art-finance prototype. Only spend what you can afford to lose.
