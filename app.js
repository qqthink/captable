/* CAP TABLE — Series 02
   A 0.25 SOL inscription and a one-in-six-thousand draw for up to 100 real xStock shares.
   Static client. No account, no server, no custody. The wallet signs; the memo is the receipt. */

(() => {
  'use strict';

  const CONFIG = {
    pool: 'GuAd2GefmvUjSQfPMkhDkKaH6fbamFYFHUS85LzhgNhp',
    house: '4mNEoWmVAYtfQFkMt34hyrMQVP3JBVTxszbhopLNfsxi',
    memoProgram: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
    ticketSol: 0.25,
    poolSol: 0.20,
    houseSol: 0.05,
    maxQty: 3,
    claimDays: 90,
    jackpotOneIn: 6000,
    maxShares: 100,
    solUsdFallback: 60,
    rpcUrls: [
      'https://solana-rpc.publicnode.com',
      'https://solana-mainnet.gateway.tatum.io'
    ],
    assets: {
      QQQX: {
        order: 1,
        label: 'QQQ',
        full: 'INVESCO QQQ TRUST · QQQX',
        ticker: 'QQQX',
        mint: 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ',
        fallbackUsd: 663.15,
        weight: 0.25
      },
      GOOGLX: {
        order: 2,
        label: 'Google',
        full: 'ALPHABET INC. · GOOGLX',
        ticker: 'GOOGLX',
        mint: 'XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN',
        fallbackUsd: 281.26,
        weight: 0.25
      },
      SPCXx: {
        order: 3,
        label: 'SpaceX',
        full: 'SPACE EXPLORATION TECHNOLOGIES · SPCXx',
        ticker: 'SPCXx',
        mint: 'Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8',
        fallbackUsd: 153.38,
        weight: 0.25
      },
      ANTx: {
        order: 4,
        label: 'Claude',
        full: 'ANTHROPIC · ANTx',
        ticker: 'ANTx',
        mint: 'XsYzw7XHj8K2WHeoeNQVyevMmzjzXfcJ8tQ4FmdN1DL',
        fallbackUsd: 142.91,
        weight: 0.25
      }
    },
    legacy: {
      GOOGL: { label: 'Google', full: 'ALPHABET INC. · GOOGL', ticker: 'GOOGL' },
      SPCX: { label: 'SpaceX', full: 'SPACEX · SPCX', ticker: 'SPCX' },
      CLAUDE: { label: 'Claude', full: 'ANTHROPIC · CLAUDE', ticker: 'CLAUDE' }
    }
  };

  const ORDER = ['QQQX', 'GOOGLX', 'SPCXx', 'ANTx'];
  const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
  const RPC_TIMEOUT_MS = 15000;

  const state = {
    provider: null,
    wallet: null,
    walletKind: '',
    connected: false,
    balance: null,
    busy: false,
    qty: 1,
    holder: '',
    solUsd: CONFIG.solUsdFallback,
    prices: Object.fromEntries(ORDER.map((s) => [s, CONFIG.assets[s].fallbackUsd])),
    poolSol: null,
    lastCert: null,
    chainItems: [],
    localItems: loadLocal(),
    wallets: [],
    registerLoading: false,
    registerError: false,
    autoConnectTried: false
  };

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  /* ---------- formatting ---------- */

  function shortAddr(addr, head = 4, tail = 4) {
    if (!addr) return '';
    return addr.slice(0, head) + '…' + addr.slice(-tail);
  }

  function solStr(n) {
    return Number(n).toFixed(2).replace(/\.00$/, '') + ' SOL';
  }

  function usdStr(n) {
    return '$' + Number(n).toFixed(2);
  }

  function fmtDate(unix) {
    if (!unix) return '—';
    try {
      return new Date(unix * 1000).toLocaleDateString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
      }).toUpperCase();
    } catch (_) { return '—'; }
  }

  function fmtShares(n) {
    const v = Number(n) || 0;
    if (v <= 0) return '0';
    if (v >= 100) return '100';
    if (v >= 1) return v.toFixed(v % 1 === 0 ? 0 : 2);
    return v.toFixed(2);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function toast(msg, kind) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show' + (kind === 'err' ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 3600);
  }

  function setStatus(msg, kind) {
    const el = $('status');
    if (!el) return;
    el.textContent = msg;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  /* ---------- sha256 / seed / draw ---------- */

  async function sha256Hex(str) {
    const bytes = new TextEncoder().encode(str);
    if (window.crypto && window.crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    throw new Error('WebCrypto is unavailable in this browser.');
  }

  function hexToBytes(hex) {
    const clean = String(hex || '').replace(/[^0-9a-fA-F]/g, '').toLowerCase();
    const out = [];
    for (let i = 0; i + 1 < clean.length; i += 2) out.push(parseInt(clean.slice(i, i + 2), 16));
    return out;
  }

  function drawFromSeed(seed) {
    const bytes = hexToBytes(seed);
    if (bytes.length < 6) throw new Error('Seed must contain at least 6 bytes of hex.');
    const roll = ((bytes[0] << 8) | bytes[1]) % 1000;
    const bucket = Math.min(3, Math.floor(roll / 250));
    const asset = ORDER[bucket];
    const u32 = (((bytes[2] << 24) | (bytes[3] << 16) | (bytes[4] << 8) | bytes[5]) >>> 0);
    const jackpot = (u32 / 4294967296) < (1 / CONFIG.jackpotOneIn);
    return { asset, jackpot, seed: String(seed).toLowerCase() };
  }

  /* ---------- wallet connection ---------- */

  function discoverWallets() {
    const found = [];
    const seen = new Set();
    const add = (id, name, provider, installUrl) => {
      if (!provider || seen.has(provider) || typeof provider.connect !== 'function') return;
      seen.add(provider);
      found.push({ id, name, provider, installUrl });
    };
    if (window.phantom?.solana) add('phantom', 'Phantom', window.phantom.solana, 'https://phantom.app/');
    if (window.solflare) add('solflare', 'Solflare', window.solflare, 'https://solflare.com/');
    if (window.backpack) add('backpack', 'Backpack', window.backpack, 'https://backpack.app/');
    if (window.solana && typeof window.solana.connect === 'function') {
      const name = window.solana.isPhantom ? 'Phantom' : window.solana.isSolflare ? 'Solflare' : 'Browser wallet';
      add(window.solana.isPhantom ? 'phantom' : window.solana.isSolflare ? 'solflare' : 'injected', name, window.solana, window.solana.isPhantom ? 'https://phantom.app/' : 'https://solflare.com/');
    }
    return found;
  }

  function attachProviderEvents(provider) {
    if (!provider || provider.__captableBound) return;
    provider.__captableBound = true;
    try {
      provider.on?.('disconnect', () => resetWallet());
      provider.on?.('accountChanged', (pubkey) => {
        if (!pubkey) { resetWallet(); return; }
        state.wallet = pubkey.toString();
        state.connected = true;
        refreshBalance();
        updateUI();
        loadRegister(true);
      });
    } catch (_) {}
  }

  async function connectProvider(entry) {
    if (!entry || state.busy) return;
    state.busy = true;
    setStatus('Connecting to ' + entry.name + '…');
    updateUI();
    try {
      const resp = await entry.provider.connect();
      const pub = (resp && resp.publicKey) || entry.provider.publicKey;
      if (!pub) throw new Error('Wallet did not return a public key.');
      state.provider = entry.provider;
      state.walletKind = entry.id;
      state.wallet = pub.toString();
      state.connected = true;
      attachProviderEvents(entry.provider);
      closeModal('walletModal');
      setStatus('Wallet connected. One ticket is 0.25 SOL.');
      updateUI();
      refreshBalance();
      loadRegister(true);
    } catch (err) {
      const msg = (err && err.message) || 'Connection cancelled.';
      setStatus(/reject|cancel|denied/i.test(msg) ? 'Connection cancelled.' : 'Could not connect: ' + msg, 'err');
    } finally {
      state.busy = false;
      updateUI();
    }
  }

  function resetWallet() {
    state.provider = null;
    state.wallet = null;
    state.walletKind = '';
    state.connected = false;
    state.balance = null;
    closeWalletMenu();
    setStatus('No account. No email. Connect a Solana wallet and sign.');
    updateUI();
  }

  async function disconnectWallet() {
    try { await state.provider?.disconnect?.(); } catch (_) {}
    resetWallet();
    toast('Wallet disconnected.');
  }

  async function refreshBalance() {
    if (!state.wallet) return;
    try {
      const connection = getConnection();
      const lamports = await connection.getBalance(new PublicKey(state.wallet), 'confirmed');
      state.balance = lamports / 1e9;
    } catch (_) {
      state.balance = null;
    }
    updateUI();
  }

  function openWalletModal() {
    renderWalletModal();
    $('walletModal').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.hidden = true;
    document.body.style.overflow = '';
  }

  function renderWalletModal() {
    const list = $('walletList');
    const sub = $('walletModalSub');
    const title = $('walletModalTitle');
    if (!state.wallets.length) {
      title.textContent = 'No wallet detected';
      sub.textContent = 'No account, no email, no signup. Install a Solana wallet, then connect.';
      list.innerHTML = [
        ['Phantom', 'https://phantom.app/'],
        ['Solflare', 'https://solflare.com/'],
        ['Backpack', 'https://backpack.app/']
      ].map(([name, url]) => `<a class="wallet-option" href="${url}" target="_blank" rel="noopener">Install ${name}<small>↗</small></a>`).join('');
      return;
    }
    title.textContent = 'Connect a wallet';
    sub.textContent = 'No account, no email. The wallet signs; the chain keeps the receipt.';
    list.innerHTML = state.wallets.map((w, i) => `<button class="wallet-option" type="button" data-wallet-index="${i}">${escapeHtml(w.name)}<small>Detected</small></button>`).join('');
    list.querySelectorAll('[data-wallet-index]').forEach((btn) => {
      btn.addEventListener('click', () => connectProvider(state.wallets[Number(btn.dataset.walletIndex)]));
    });
  }

  function openConnect() {
    state.wallets = discoverWallets();
    if (state.wallets.length === 1) { connectProvider(state.wallets[0]); return; }
    openWalletModal();
  }

  function closeWalletMenu() {
    const m = $('walletMenu');
    if (m) m.hidden = true;
  }

  async function tryAutoConnect() {
    if (state.autoConnectTried) return;
    state.autoConnectTried = true;
    const wallets = discoverWallets();
    if (!wallets.length) return;
    const entry = wallets.find((w) => w.id === 'phantom') || wallets[0];
    try {
      const resp = await entry.provider.connect({ onlyIfTrusted: true });
      const pub = (resp && resp.publicKey) || entry.provider.publicKey;
      if (!pub) return;
      state.provider = entry.provider;
      state.walletKind = entry.id;
      state.wallet = pub.toString();
      state.connected = true;
      attachProviderEvents(entry.provider);
      updateUI();
      refreshBalance();
      loadRegister(true);
    } catch (_) { /* not trusted yet */ }
  }

  /* ---------- Solana RPC ---------- */

  const { PublicKey, Transaction, SystemProgram, TransactionInstruction, Connection } = window.solanaWeb3;
  const connections = CONFIG.rpcUrls.map((u) => new Connection(u, 'confirmed'));

  function getConnection() { return connections[0]; }

  async function rpcFetch(method, params, primaryOnly = false) {
    let lastErr;
    const urls = primaryOnly ? CONFIG.rpcUrls.slice(0, 1) : CONFIG.rpcUrls;
    for (const url of urls) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), RPC_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
          signal: ctrl.signal
        });
        const json = await res.json();
        if (json.error) throw new Error(json.error.message || 'RPC error');
        if (json.result === undefined || json.result === null) throw new Error('Empty RPC result');
        clearTimeout(timer);
        return json.result;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
      }
    }
    throw lastErr || new Error('RPC unavailable');
  }

  async function getLatestBlockhash() {
    const result = await rpcFetch('getLatestBlockhash', [{ commitment: 'confirmed' }]);
    return { blockhash: result.value.blockhash, lastValidBlockHeight: result.value.lastValidBlockHeight };
  }

  async function sendAndConfirm(provider, tx) {
    const signed = await provider.signTransaction(tx);
    const raw = signed.serialize();
    let sig = null;
    let lastErr = null;
    for (const conn of connections) {
      try {
        sig = await conn.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 });
        if (sig) break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!sig) throw lastErr || new Error('Could not broadcast the transaction.');
    const start = Date.now();
    while (Date.now() - start < 90000) {
      try {
        const status = await rpcFetch('getSignatureStatuses', [[sig], { searchTransactionHistory: true }]);
        const s = status && status.value && status.value[0];
        if (s) {
          if (s.err) throw new Error('Transaction failed on-chain: ' + JSON.stringify(s.err));
          if (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized') {
            return { sig, confirmationStatus: s.confirmationStatus };
          }
        }
      } catch (err) {
        if (String(err.message || '').includes('failed on-chain')) throw err;
      }
      await sleep(1500);
    }
    throw new Error('Confirmation timed out. Check Solscan: ' + sig);
  }

  /* ---------- market marks + pool ---------- */

  async function fetchSolPrice() {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', { signal: ctrl.signal });
      clearTimeout(timer);
      const data = await res.json();
      const price = Number(data?.solana?.usd);
      if (price > 0) state.solUsd = price;
    } catch (_) { /* fallback mark */ }
  }

  async function fetchPrices() {
    await Promise.all(ORDER.map(async (sym) => {
      const asset = CONFIG.assets[sym];
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6000);
        const res = await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(asset.mint)}`, { signal: ctrl.signal });
        clearTimeout(timer);
        const arr = await res.json();
        const t = Array.isArray(arr) ? (arr.find((x) => x.id === asset.mint) || arr[0]) : null;
        const price = Number(t?.usdPrice);
        if (price > 0) state.prices[sym] = price;
      } catch (_) { /* keep fallback */ }
    }));
  }

  function assetMark(sym) {
    const a = CONFIG.assets[sym];
    if (!a) return 0;
    return state.prices[sym] || a.fallbackUsd;
  }

  function updateMarks() {
    for (const sym of ORDER) {
      const el = $('mark-' + sym);
      if (el) el.textContent = usdStr(assetMark(sym));
    }
  }

  async function getPoolBalance() {
    try {
      const result = await rpcFetch('getBalance', [CONFIG.pool, { commitment: 'confirmed' }]);
      if (result && typeof result.value === 'number') return result.value / 1e9;
    } catch (_) {}
    return null;
  }

  function currentMaxShares(sym, poolSol) {
    const p = assetMark(sym);
    if (!p) return 0;
    const raw = (poolSol * state.solUsd) / p;
    return Math.min(CONFIG.maxShares, Math.floor(raw * 100) / 100);
  }

  function renderPoolCoverage(poolSol) {
    const el = $('poolCoverage');
    if (!el) return;
    if (poolSol == null) { el.textContent = 'Pool read unavailable.'; return; }
    el.innerHTML = ORDER.map((sym) => {
      const sh = currentMaxShares(sym, poolSol);
      return `<span><b>${escapeHtml(CONFIG.assets[sym].ticker)}</b> ${fmtShares(sh)} sh</span>`;
    }).join('');
  }

  async function refreshPool() {
    const poolSol = await getPoolBalance();
    state.poolSol = poolSol;
    const balEl = $('poolBalance');
    const usdEl = $('poolUsd');
    if (poolSol == null) {
      if (balEl) balEl.textContent = '—';
      if (usdEl) usdEl.textContent = 'RPC unavailable';
      renderPoolCoverage(null);
      return;
    }
    if (balEl) balEl.textContent = poolSol.toFixed(4) + ' SOL';
    if (usdEl) usdEl.textContent = '≈ ' + usdStr(poolSol * state.solUsd) + ' at SOL $' + state.solUsd.toFixed(2);
    renderPoolCoverage(poolSol);
  }

  async function refreshMarket() {
    await Promise.allSettled([fetchSolPrice(), fetchPrices()]);
    updateMarks();
    updateUI();
    await refreshPool();
  }

  /* ---------- tickets ---------- */

  function holderName() {
    const raw = ($('holderInput')?.value || '').replace(/\s+/g, ' ').trim();
    return (raw || 'THE BEARER').slice(0, 24).toUpperCase();
  }

  function totalLamports() {
    return Math.round(CONFIG.ticketSol * 1e9) * state.qty;
  }

  function poolLamports() {
    return Math.round(CONFIG.poolSol * 1e9) * state.qty;
  }

  function houseLamports() {
    return Math.round(CONFIG.houseSol * 1e9) * state.qty;
  }

  async function mint() {
    if (state.busy) return;
    if (!state.connected || !state.provider) { openConnect(); return; }
    if (!window.solanaWeb3) { setStatus('Solana library failed to load.', 'err'); return; }
    if (state.qty < 1 || state.qty > CONFIG.maxQty) { setStatus('Choose 1 to 3 tickets.', 'err'); return; }

    state.busy = true;
    updateUI();
    setStatus('Preparing your ticket…');
    let pendingSig = null;
    try {
      await Promise.allSettled([fetchSolPrice(), fetchPrices()]);
      const payer = new PublicKey(state.wallet);
      const blockRef = await getLatestBlockhash();
      const blockhash = blockRef.blockhash;
      const poolBefore = await getPoolBalance();
      if (poolBefore == null) throw new Error('Could not read the prize pool. Try again.');
      const now = Math.floor(Date.now() / 1000);
      const maturity = now + CONFIG.claimDays * 86400;
      const certs = [];

      for (let i = 0; i < state.qty; i++) {
        const seed = (await sha256Hex(`${blockhash}|${state.wallet}|${i}`)).slice(0, 16);
        const d = drawFromSeed(seed);
        const shares = d.jackpot
          ? Math.min(CONFIG.maxShares, Math.floor(((poolBefore + CONFIG.poolSol * state.qty) * state.solUsd / assetMark(d.asset)) * 100) / 100)
          : 0;
        certs.push({
          ...d,
          shares,
          serial: seed.slice(0, 6).toUpperCase(),
          holder: holderName(),
          ts: now,
          maturity,
          index: i
        });
      }

      const tx = new Transaction();
      tx.add(SystemProgram.transfer({ fromPubkey: payer, toPubkey: new PublicKey(CONFIG.pool), lamports: poolLamports() }));
      tx.add(SystemProgram.transfer({ fromPubkey: payer, toPubkey: new PublicKey(CONFIG.house), lamports: houseLamports() }));
      for (const c of certs) {
        const memo = JSON.stringify({
          p: 'capjack',
          v: 2,
          h: c.holder,
          a: c.asset,
          w: c.shares,
          j: c.jackpot ? 1 : 0,
          s: c.seed,
          t: c.ts,
          m: c.maturity,
          ...(state.qty > 1 ? { q: state.qty, i: c.index } : {})
        });
        tx.add(new TransactionInstruction({
          programId: new PublicKey(MEMO),
          keys: [],
          data: Buffer.from(memo, 'utf8')
        }));
      }
      tx.feePayer = payer;
      tx.recentBlockhash = blockhash;

      setStatus('Confirm the signature in your wallet…');
      const result = await sendAndConfirm(state.provider, tx);
      pendingSig = result.sig;

      const items = certs.map((c) => ({ ...c, sig: result.sig, series: 'S02', genesis: false }));
      state.lastCert = items[0];
      state.localItems = [...items, ...state.localItems].slice(0, 80);
      saveLocal();
      renderCert(state.lastCert);

      const wins = items.filter((c) => c.jackpot);
      if (wins.length) {
        setStatus(`JACKPOT. No. ${wins[0].serial} · ${fmtShares(wins[0].shares)} shares of ${CONFIG.assets[wins[0].asset].ticker}. Claim by ${fmtDate(wins[0].maturity)}.`, 'ok');
        toast('JACKPOT · ' + fmtShares(wins[0].shares) + ' shares of ' + CONFIG.assets[wins[0].asset].ticker);
      } else {
        setStatus(`No jackpot. No. ${items[0].serial} is inscribed; the ticket is yours.`, 'ok');
        toast('No jackpot · inscribed on Solana');
      }
      renderRegister(mergeItems(state.chainItems, state.localItems));
      loadRegister(true);
      refreshPool();
      refreshBalance();
      window.setTimeout(() => { const c = $('cert'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 300);
    } catch (err) {
      let msg = (err && err.message) || 'Ticket failed.';
      if (/user rejected|rejected the request|declined/i.test(msg)) msg = 'Signature declined. Nothing was sent.';
      else if (/insufficient|0x1/i.test(msg)) msg = 'Not enough SOL for the ticket plus network fees.';
      else if (/blockhash/i.test(msg)) msg = 'The blockhash expired before the wallet signed. Try again.';
      setStatus(pendingSig ? `Pending confirmation: ${shortAddr(pendingSig, 6, 6)} — check Solscan.` : msg, 'err');
      if (pendingSig) toast('Transaction sent; confirmation pending.');
    } finally {
      state.busy = false;
      updateUI();
    }
  }

  /* ---------- local storage + register ---------- */

  const LOCAL_KEY = 'captable_local_v2';
  const CACHE_KEY = 'captable_register_v2';

  function loadLocal() {
    try {
      const arr = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
      return Array.isArray(arr) ? arr.filter((x) => x && x.sig && x.asset) : [];
    } catch (_) { return []; }
  }

  function saveLocal() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state.localItems.slice(0, 80))); } catch (_) {}
  }

  function mergeItems(chain, local) {
    const map = new Map();
    for (const item of [...local, ...chain]) {
      if (!item || !item.sig) continue;
      const key = item.sig + ':' + (item.serial || '');
      if (!map.has(key)) map.set(key, item);
    }
    return [...map.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }

  function extractMemo(ix) {
    if (!ix) return null;
    if (ix.programId !== MEMO && ix.program !== 'spl-memo') return null;
    if (typeof ix.parsed === 'string') return ix.parsed;
    if (ix.parsed && typeof ix.parsed === 'object') return ix.parsed.memo || ix.parsed.info || null;
    return null;
  }

  function parseMemoData(data, tx, sig) {
    if (!data) return null;
    const base = {
      serial: String(data.s || '').slice(0, 6).toUpperCase(),
      holder: String(data.h || 'THE BEARER').slice(0, 24).toUpperCase(),
      seed: String(data.s || '').toLowerCase(),
      ts: Number(data.t) || tx.blockTime || 0,
      maturity: Number(data.m) || ((Number(data.t) || tx.blockTime || 0) + CONFIG.claimDays * 86400),
      sig,
      blockTime: tx.blockTime || 0,
      slot: tx.slot || 0,
      genesis: !!data.g
    };
    if (data.p === 'capjack') {
      if (!CONFIG.assets[data.a]) return null;
      return { ...base, asset: data.a, shares: Number(data.w) || 0, jackpot: !!data.j, series: 'S02', legacy: false };
    }
    if (data.p === 'captable') {
      if (!CONFIG.legacy[data.a]) return null;
      return { ...base, asset: data.a, shares: 0, units: Number(data.u) || 0, jackpot: false, series: 'S01', legacy: true };
    }
    return null;
  }

  async function fetchOnChainRegister() {
    const sigs = await rpcFetch('getSignaturesForAddress', [CONFIG.pool, { limit: 30, commitment: 'confirmed' }], true);
    if (!Array.isArray(sigs) || !sigs.length) return [];
    const results = new Array(sigs.length).fill(null);
    let cursor = 0;
    let fetched = 0;
    async function worker() {
      while (cursor < sigs.length) {
        const i = cursor++;
        try {
          results[i] = await rpcFetch('getTransaction', [
            sigs[i].signature,
            { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }
          ], true);
          if (results[i]) fetched++;
        } catch (_) {
          results[i] = null;
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, () => worker()));
    if (fetched === 0) throw new Error('RPC returned no transactions');
    const out = [];
    for (let i = 0; i < sigs.length; i++) {
      const tx = results[i];
      if (!tx || !tx.meta || tx.meta.err) continue;
      const ixs = tx.transaction?.message?.instructions || [];
      for (const ix of ixs) {
        const memo = extractMemo(ix);
        if (!memo || !memo.includes('"p":"')) continue;
        let data;
        try { data = JSON.parse(memo); } catch (_) { continue; }
        const item = parseMemoData(data, tx, sigs[i].signature);
        if (item) out.push(item);
      }
    }
    return out;
  }

  async function fetchGenesisFallback() {
    try {
      const res = await fetch('genesis.json', { cache: 'no-store' });
      if (!res.ok) return [];
      const arr = await res.json();
      return (Array.isArray(arr) ? arr : []).map((x) => ({
        ...x,
        series: x.series || 'S01',
        legacy: (x.series || 'S01') !== 'S02',
        shares: Number(x.shares) || 0,
        jackpot: !!x.jackpot
      }));
    } catch (_) { return []; }
  }

  async function loadRegister(force = false) {
    if (state.registerLoading && !force) return;
    state.registerLoading = true;
    try {
      const cached = (() => {
        try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (_) { return null; }
      })();
      if (!force && cached && cached.items && Date.now() - cached.ts < 45000) {
        state.chainItems = cached.items;
        renderRegister(mergeItems(state.chainItems, state.localItems));
        $('registerStatus').textContent = `Live register · ${mergeItems(state.chainItems, state.localItems).length} inscription${mergeItems(state.chainItems, state.localItems).length === 1 ? '' : 's'} · cached ${Math.round((Date.now() - cached.ts) / 1000)}s ago`;
        return;
      }
      $('registerStatus').textContent = 'Reading the chain…';
      let items = [];
      try {
        items = await fetchOnChainRegister();
      } catch (err) {
        items = await fetchGenesisFallback();
        state.registerError = true;
      }
      state.chainItems = items;
      if (!state.registerError) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), items })); } catch (_) {}
      }
      const merged = mergeItems(state.chainItems, state.localItems);
      renderRegister(merged);
      $('registerStatus').textContent = state.registerError
        ? `Live read unavailable · showing ${merged.length} cached inscription${merged.length === 1 ? '' : 's'}`
        : `Live register · ${merged.length} inscription${merged.length === 1 ? '' : 's'} · Solana mainnet`;
    } finally {
      state.registerLoading = false;
    }
  }

  function renderRegister(items) {
    const body = $('registerBody');
    if (!body) return;
    if (!items.length) {
      body.innerHTML = '<tr class="empty-row"><td colspan="5">The register is open. No inscriptions yet.</td></tr>';
      return;
    }
    body.innerHTML = items.map((it) => {
      const legacy = !!it.legacy;
      const a = legacy ? CONFIG.legacy[it.asset] : CONFIG.assets[it.asset];
      if (!a) return '';
      const tx = it.sig ? `<a href="https://solscan.io/tx/${encodeURIComponent(it.sig)}" target="_blank" rel="noopener">${shortAddr(it.sig, 6, 6)} ↗</a>` : '—';
      const draw = legacy
        ? `<b>${escapeHtml(a.ticker)}</b> · ${Number(it.units) || 0}u`
        : `<b>${escapeHtml(a.ticker)}</b> · ${it.jackpot ? fmtShares(it.shares) + ' sh' : 'no jackpot'}`;
      const result = legacy
        ? 'SERIES 01'
        : it.jackpot
          ? '<span class="result-win">JACKPOT</span>'
          : '<span class="result-lose">NO JACKPOT</span>';
      const tag = it.genesis ? '<span class="genesis-tag">GENESIS</span>' : (legacy ? '<span class="genesis-tag">S01</span>' : '');
      return `<tr class="${it.jackpot ? 'win-row' : ''}">
        <td class="no">#${escapeHtml(it.serial || '—')}</td>
        <td class="holder">${escapeHtml(it.holder || 'THE BEARER')}${tag}</td>
        <td class="draw">${draw}</td>
        <td class="matures">${result}</td>
        <td class="tx">${tx}</td>
      </tr>`;
    }).join('');
  }

  /* ---------- certificate ---------- */

  function sampleCert() {
    return {
      serial: 'SAMPLE',
      holder: holderName(),
      asset: 'QQQX',
      shares: 100,
      jackpot: true,
      seed: 'a1b2c3d4e5f60718',
      ts: null,
      maturity: null,
      sample: true
    };
  }

  function renderCert(cert) {
    const c = cert || sampleCert();
    const a = CONFIG.assets[c.asset] || CONFIG.assets.QQQX;
    const name = c.holder || 'THE BEARER';
    $('certNo').textContent = c.serial || 'SAMPLE';
    $('certName').textContent = name;
    const len = Array.from(name).length;
    $('certName').style.fontSize = len > 20 ? '6.2cqw' : len > 15 ? '7.2cqw' : '8.4cqw';
    $('certUnits').textContent = cert ? fmtShares(c.shares) : '100';
    $('certAsset').textContent = a.full;
    $('certSeed').textContent = cert && c.seed ? c.seed.toUpperCase() : '—';
    $('certDate').textContent = c.ts ? fmtDate(c.ts) : 'SERIES 02';
    $('certMature').textContent = c.maturity ? fmtDate(c.maturity) : 'T + 90 DAYS';
    const stamp = $('certStamp');
    stamp.textContent = cert ? (c.jackpot ? 'JACKPOT' : 'NO PRIZE') : 'SPECIMEN';
    stamp.classList.toggle('sealed', !!(cert && c.jackpot));
    stamp.classList.toggle('lost', !!(cert && !c.jackpot));
    renderSealGlyph(c.seed || 'a1b2c3d4e5f60718');
  }

  function renderSealGlyph(seed) {
    const g = $('sealGlyph');
    if (!g) return;
    const bytes = hexToBytes(seed.padEnd(16, '0').slice(0, 16));
    if (bytes.length < 6) return;
    let html = '';
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 - Math.PI / 2 + ((bytes[i % 8] % 9) - 4) * 0.014;
      const r1 = 10 + (bytes[(i * 3) % 8] % 5);
      const r2 = 22 + (bytes[(i * 5 + 1) % 8] % 11);
      html += `<line x1="${(60 + Math.cos(ang) * r1).toFixed(1)}" y1="${(60 + Math.sin(ang) * r1).toFixed(1)}" x2="${(60 + Math.cos(ang) * r2).toFixed(1)}" y2="${(60 + Math.sin(ang) * r2).toFixed(1)}" stroke="currentColor" stroke-width="0.9" />`;
    }
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + (bytes[0] % 10) * 0.03;
      const r = 6 + (bytes[i] % 5);
      pts.push(`${(60 + Math.cos(ang) * r).toFixed(1)},${(60 + Math.sin(ang) * r).toFixed(1)}`);
    }
    html += `<polygon points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="0.9" />`;
    html += '<circle cx="60" cy="60" r="2.1" fill="currentColor" />';
    g.innerHTML = html;
  }

  /* ---------- UI ---------- */

  function updateUI() {
    const walletBtn = $('walletBtn');
    if (walletBtn) {
      walletBtn.textContent = state.connected ? shortAddr(state.wallet || '', 4, 4) : 'Connect wallet';
      walletBtn.classList.toggle('connected', state.connected);
    }
    const menuAddr = $('walletMenuAddr');
    const menuBal = $('walletMenuBal');
    if (menuAddr) menuAddr.textContent = state.wallet || '—';
    if (menuBal) menuBal.textContent = state.balance != null ? 'Balance: ' + state.balance.toFixed(4) + ' SOL' : 'Balance: —';

    $('qtyVal').textContent = String(state.qty);
    $('qtyMinus').disabled = state.qty <= 1 || state.busy;
    $('qtyPlus').disabled = state.qty >= CONFIG.maxQty || state.busy;

    $('ticketTotal').textContent = solStr(CONFIG.ticketSol * state.qty);
    $('ticketUsd').textContent = '≈ ' + usdStr(CONFIG.ticketSol * state.qty * state.solUsd) + ' at SOL $' + state.solUsd.toFixed(2);

    const mintBtn = $('mintBtn');
    if (mintBtn) {
      if (state.busy) {
        mintBtn.textContent = 'Sealing…';
        mintBtn.disabled = true;
      } else if (!state.connected) {
        mintBtn.textContent = 'Connect wallet to buy a ticket';
        mintBtn.disabled = false;
      } else if (state.balance != null && state.balance * 1e9 < totalLamports() + 100000) {
        mintBtn.textContent = 'Insufficient SOL';
        mintBtn.disabled = true;
      } else {
        mintBtn.textContent = `Buy ${state.qty} ticket${state.qty > 1 ? 's' : ''} · ${solStr(CONFIG.ticketSol * state.qty)}`;
        mintBtn.disabled = false;
      }
    }
    if (!state.lastCert) renderCert(null);
  }

  /* ---------- events ---------- */

  function bindEvents() {
    $('walletBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.connected) {
        const menu = $('walletMenu');
        menu.hidden = !menu.hidden;
      } else {
        openConnect();
      }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.wallet-area')) closeWalletMenu();
    });
    $('copyWalletBtn')?.addEventListener('click', () => copyText(state.wallet || ''));
    $('disconnectBtn')?.addEventListener('click', disconnectWallet);
    $('copyContractBtn')?.addEventListener('click', () => copyText(CONFIG.pool));
    $('mintBtn')?.addEventListener('click', () => {
      if (!state.connected) { openConnect(); return; }
      mint();
    });
    $('qtyMinus')?.addEventListener('click', () => { state.qty = clamp(state.qty - 1, 1, CONFIG.maxQty); updateUI(); });
    $('qtyPlus')?.addEventListener('click', () => { state.qty = clamp(state.qty + 1, 1, CONFIG.maxQty); updateUI(); });
    $('holderInput')?.addEventListener('input', (e) => {
      const val = e.target.value.toUpperCase();
      if (e.target.value !== val) e.target.value = val;
      state.holder = val;
      if (!state.lastCert) { $('certName').textContent = holderName(); renderCert(null); }
    });
    $('refreshRegister')?.addEventListener('click', () => loadRegister(true));
    $('verifyBtn')?.addEventListener('click', () => {
      const seed = ($('verifySeed')?.value || '').trim().toLowerCase();
      const out = $('verifyOut');
      if (!/^[0-9a-f]{16}$/.test(seed)) {
        out.textContent = 'Enter exactly 16 hex characters.';
        return;
      }
      try {
        const d = drawFromSeed(seed);
        const a = CONFIG.assets[d.asset];
        const prize = d.jackpot ? 'JACKPOT' : 'NO JACKPOT';
        out.innerHTML = `<strong>${prize}</strong> · <strong>${escapeHtml(a.ticker)}</strong> · ${d.jackpot ? 'prize is pool-backed at mint' : 'non-winning inscription'}`;
      } catch (err) {
        out.textContent = 'Could not compute: ' + (err.message || 'invalid seed');
      }
    });
    $('verifySeed')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('verifyBtn')?.click(); });
    document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => closeModal(el.dataset.close)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal('walletModal'); closeWalletMenu(); } });
    $('walletModal')?.addEventListener('click', (e) => { if (e.target === $('walletModal')) closeModal('walletModal'); });
  }

  async function copyText(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied to clipboard.');
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('Copied to clipboard.'); } catch (__) { toast('Copy failed.', 'err'); }
      ta.remove();
    }
  }

  /* ---------- init ---------- */

  function init() {
    bindEvents();
    state.wallets = discoverWallets();
    state.localItems = loadLocal();
    renderCert(null);
    updateUI();
    if (state.localItems.length) renderRegister(mergeItems([], state.localItems));
    loadRegister(false);
    refreshMarket();
    window.setTimeout(tryAutoConnect, 300);
  }

  window.CapTable = {
    CONFIG,
    drawFromSeed,
    sha256Hex,
    currentMaxShares,
    renderCert,
    getState: () => ({ ...state })
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
