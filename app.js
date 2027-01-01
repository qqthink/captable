/* CAP TABLE — Series 01
   Static client. No account, no server, no custody.
   The wallet signs; the memo is the receipt. */

(() => {
  'use strict';

  const CONFIG = {
    treasury: 'GuAd2GefmvUjSQfPMkhDkKaH6fbamFYFHUS85LzhgNhp',
    memoProgram: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
    ticketSol: 0.25,
    maxQty: 3,
    maturityDays: 90,
    unitDivisor: 1000,
    series: 'S01',
    rpcUrls: [
      'https://solana-rpc.publicnode.com',
      'https://solana-mainnet.gateway.tatum.io'
    ],
    solUsdFallback: 60,
    assets: {
      GOOGL: {
        order: 1,
        label: 'Google',
        full: 'ALPHABET INC. · GOOGL',
        ticker: 'GOOGL',
        markUsd: 260.0,
        weight: 0.35
      },
      SPCX: {
        order: 2,
        label: 'SpaceX',
        full: 'SPACEX · SPCX',
        ticker: 'SPCX',
        markUsd: 180.0,
        weight: 0.35
      },
      CLAUDE: {
        order: 3,
        label: 'Claude',
        full: 'ANTHROPIC · CLAUDE',
        ticker: 'CLAUDE',
        markUsd: 90.0,
        weight: 0.30
      }
    },
    minUnits: 60,
    modeUnits: 80,
    maxUnits: 100
  };

  const ASSET_ORDER = ['GOOGL', 'SPCX', 'CLAUDE'];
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
    lastCert: null,
    chainItems: [],
    localItems: loadLocal(),
    wallets: [],
    registerLoaded: false,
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
    toast._t = setTimeout(() => { el.className = 'toast'; }, 3400);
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

  function triangular(a, mode, b, u1, u2) {
    const f = (mode - a) / (b - a);
    if (u1 < f) return a + Math.sqrt(u1 * (b - a) * (mode - a));
    return b - Math.sqrt((1 - u1) * (b - a) * (b - mode));
  }

  function drawFromSeed(seed) {
    const bytes = hexToBytes(seed);
    if (bytes.length < 6) throw new Error('Seed must contain at least 6 bytes of hex.');
    const roll = ((bytes[0] << 8) | bytes[1]) % 1000;
    let cum = 0;
    let asset = ASSET_ORDER[ASSET_ORDER.length - 1];
    for (const sym of ASSET_ORDER) {
      cum += Math.round(CONFIG.assets[sym].weight * 1000);
      if (roll < cum) { asset = sym; break; }
    }
    const u1 = ((bytes[2] << 8) | bytes[3]) / 65536;
    const u2 = ((bytes[4] << 8) | bytes[5]) / 65536;
    const units = clamp(Math.round(triangular(CONFIG.minUnits, CONFIG.modeUnits, CONFIG.maxUnits, u1, u2)), CONFIG.minUnits, CONFIG.maxUnits);
    return { asset, units, seed: String(seed).toLowerCase() };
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
      setStatus('Wallet connected. Set a name and sign to inscribe.');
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
    const wallets = state.wallets;
    if (!wallets.length) {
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
    list.innerHTML = wallets.map((w, i) => `<button class="wallet-option" type="button" data-wallet-index="${i}">${escapeHtml(w.name)}<small>${w.id === 'phantom' ? 'Detected' : 'Detected'}</small></button>`).join('');
    list.querySelectorAll('[data-wallet-index]').forEach((btn) => {
      btn.addEventListener('click', () => connectProvider(wallets[Number(btn.dataset.walletIndex)]));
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

  function getConnection() {
    return connections[0];
  }

  async function rpcFetch(method, params) {
    let lastErr;
    for (const url of CONFIG.rpcUrls) {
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

  async function rpcBatch(calls) {
    let lastErr;
    for (const url of CONFIG.rpcUrls) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), RPC_TIMEOUT_MS);
      try {
        const body = calls.map((c, i) => ({ jsonrpc: '2.0', id: i + 1, method: c.method, params: c.params }));
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: ctrl.signal
        });
        const json = await res.json();
        if (!Array.isArray(json)) throw new Error('Batch RPC failed');
        const byId = new Map(json.map((r) => [String(r.id), r]));
        clearTimeout(timer);
        return calls.map((_, i) => {
          const r = byId.get(String(i + 1));
          return r && r.result !== undefined ? r.result : null;
        });
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
      }
    }
    throw lastErr || new Error('RPC batch unavailable');
  }

  async function getLatestBlockhash() {
    const result = await rpcFetch('getLatestBlockhash', [{ commitment: 'confirmed' }]);
    return { blockhash: result.value.blockhash, lastValidBlockHeight: result.value.lastValidBlockHeight };
  }

  async function sendAndConfirm(provider, tx, blockhash, lastValidBlockHeight) {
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
        // If the first endpoint already accepted it, the second may say "already processed".
        const msg = String((err && err.message) || '');
        if (/already processed|already been processed/i.test(msg)) {
          try {
            const status = await conn.getSignatureStatuses([raw]);
            // not enough to recover the signature from raw, so continue
          } catch (_) {}
        }
      }
    }
    if (!sig) throw lastErr || new Error('Could not broadcast the transaction.');
    const start = Date.now();
    while (Date.now() - start < 90000) {
      try {
        const status = await Promise.race([
          rpcFetch('getSignatureStatuses', [[sig], { searchTransactionHistory: true }]),
          new Promise((_, rej) => setTimeout(() => rej(new Error('status timeout')), 5000))
        ]);
        const s = status && status.value && status.value[0];
        if (s) {
          if (s.err) throw new Error('Transaction failed on-chain: ' + JSON.stringify(s.err));
          if (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized') {
            return { sig, confirmationStatus: s.confirmationStatus };
          }
        }
      } catch (err) {
        if (String(err.message || '').includes('failed on-chain')) throw err;
        // keep polling
      }
      await sleep(1500);
    }
    throw new Error('Confirmation timed out. Check Solscan: ' + sig);
  }

  /* ---------- inscription ---------- */

  function holderName() {
    const raw = ($('holderInput')?.value || '').replace(/\s+/g, ' ').trim();
    return (raw || 'THE BEARER').slice(0, 24).toUpperCase();
  }

  function ticketLamports() {
    return Math.round(CONFIG.ticketSol * 1e9);
  }

  function totalLamports() {
    return ticketLamports() * state.qty;
  }

  async function mint() {
    if (state.busy) return;
    if (!state.connected || !state.provider) { openConnect(); return; }
    if (!window.solanaWeb3) { setStatus('Solana library failed to load.', 'err'); return; }
    if (state.qty < 1 || state.qty > CONFIG.maxQty) { setStatus('Choose 1 to 3 inscriptions.', 'err'); return; }
    if (state.balance != null && state.balance * 1e9 < totalLamports() + 100000) {
      setStatus('Not enough SOL. You need about ' + solStr(totalLamports() / 1e9 + 0.0001) + ' plus network fees.', 'err');
      return;
    }

    state.busy = true;
    updateUI();
    setStatus('Preparing your inscription…');
    let pendingSig = null;
    try {
      const payer = new PublicKey(state.wallet);
      const blockRef = await getLatestBlockhash();
      const blockhash = blockRef.blockhash;
      const now = Math.floor(Date.now() / 1000);
      const maturity = now + CONFIG.maturityDays * 86400;
      const draws = [];

      for (let i = 0; i < state.qty; i++) {
        const seed = (await sha256Hex(`${blockhash}|${state.wallet}|${i}`)).slice(0, 16);
        const draw = drawFromSeed(seed);
        draws.push({
          ...draw,
          serial: seed.slice(0, 6).toUpperCase(),
          holder: holderName(),
          ts: now,
          maturity,
          index: i
        });
      }

      const tx = new Transaction();
      tx.add(SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: new PublicKey(CONFIG.treasury),
        lamports: totalLamports()
      }));
      for (const d of draws) {
        const memo = JSON.stringify({
          p: 'captable',
          v: 1,
          h: d.holder,
          a: d.asset,
          u: d.units,
          s: d.seed,
          t: d.ts,
          m: d.maturity,
          ...(d.index === 0 && state.qty > 1 ? { q: state.qty, i: d.index } : {})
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
      const result = await sendAndConfirm(state.provider, tx, blockhash, blockRef.lastValidBlockHeight);
      pendingSig = result.sig;

      const certs = draws.map((d) => ({ ...d, sig: result.sig, genesis: false }));
      state.lastCert = certs[0];
      state.localItems = [...certs, ...state.localItems].slice(0, 80);
      saveLocal();
      renderCert(state.lastCert);
      setStatus(
        state.qty === 1
          ? `Inscribed. No. ${certs[0].serial} is live on Solana.`
          : `Inscribed. ${state.qty} certificates are live: ${certs.map((c) => c.serial).join(', ')}.`,
        'ok'
      );
      toast('Sealed on Solana · ' + shortAddr(result.sig, 6, 6));
      renderRegister(mergeItems(state.chainItems, state.localItems));
      loadRegister(true);
      refreshBalance();
      window.setTimeout(() => { const c = $('cert'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 300);
    } catch (err) {
      let msg = (err && err.message) || 'Inscription failed.';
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

  const LOCAL_KEY = 'captable_local_v1';
  const CACHE_KEY = 'captable_register_v1';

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

  async function fetchOnChainRegister() {
    const sigs = await rpcFetch('getSignaturesForAddress', [CONFIG.treasury, { limit: 25, commitment: 'confirmed' }]);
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
          ]);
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
        if (!memo || !memo.includes('"p":"captable"')) continue;
        let data;
        try { data = JSON.parse(memo); } catch (_) { continue; }
        if (!data || data.p !== 'captable' || !data.s || !data.a) continue;
        const asset = CONFIG.assets[data.a] ? data.a : null;
        if (!asset) continue;
        const units = clamp(Number(data.u) || 0, 0, CONFIG.maxUnits);
        out.push({
          serial: String(data.s).slice(0, 6).toUpperCase(),
          holder: String(data.h || 'THE BEARER').slice(0, 24).toUpperCase(),
          asset,
          units,
          seed: String(data.s).toLowerCase(),
          ts: Number(data.t) || tx.blockTime || 0,
          maturity: Number(data.m) || ((Number(data.t) || tx.blockTime || 0) + CONFIG.maturityDays * 86400),
          sig: sigs[i].signature,
          blockTime: tx.blockTime || 0,
          slot: tx.slot || 0,
          genesis: !!data.g
        });
      }
    }
    return out;
  }

  async function fetchGenesisFallback() {
    try {
      const res = await fetch('genesis.json', { cache: 'no-store' });
      if (!res.ok) return [];
      const arr = await res.json();
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  async function loadRegister(force = false) {
    if (state.registerLoading) { if (!force) return; }
    state.registerLoading = true;
    try {
      const cached = (() => {
        try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (_) { return null; }
      })();
      if (!force && cached && cached.items && Date.now() - cached.ts < 45000) {
        state.chainItems = cached.items;
        state.registerLoaded = true;
        state.registerError = false;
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
      state.registerLoaded = true;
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
      const a = CONFIG.assets[it.asset] || CONFIG.assets.GOOGL;
      const tx = it.sig ? `<a href="https://solscan.io/tx/${encodeURIComponent(it.sig)}" target="_blank" rel="noopener">${shortAddr(it.sig, 6, 6)} ↗</a>` : '—';
      return `<tr>
        <td class="no">#${escapeHtml(it.serial || '—')}</td>
        <td class="holder">${escapeHtml(it.holder || 'THE BEARER')}${it.genesis ? '<span class="genesis-tag">GENESIS</span>' : ''}</td>
        <td class="draw"><b>${escapeHtml(a.ticker)}</b> · ${Number(it.units) || 0}u</td>
        <td class="matures">${fmtDate(it.maturity || it.ts)}</td>
        <td class="tx">${tx}</td>
      </tr>`;
    }).join('');
  }

  /* ---------- certificate ---------- */

  function sampleCert() {
    return {
      serial: 'SAMPLE',
      holder: holderName(),
      asset: 'GOOGL',
      units: 82,
      seed: 'a1b2c3d4e5f60718',
      ts: null,
      maturity: null,
      stamp: 'SPECIMEN'
    };
  }

  function renderCert(cert) {
    const c = cert || sampleCert();
    const a = CONFIG.assets[c.asset] || CONFIG.assets.GOOGL;
    const name = c.holder || 'THE BEARER';
    $('certNo').textContent = c.serial || 'SAMPLE';
    $('certName').textContent = name;
    const len = Array.from(name).length;
    $('certName').style.fontSize = len > 20 ? '6.2cqw' : len > 15 ? '7.2cqw' : '8.4cqw';
    $('certUnits').textContent = String(c.units);
    $('certAsset').textContent = a.full;
    $('certSeed').textContent = c.seed && c.seed !== 'a1b2c3d4e5f60718' && cert ? c.seed.toUpperCase() : '—';
    $('certDate').textContent = c.ts ? fmtDate(c.ts) : 'SERIES 01';
    $('certMature').textContent = c.maturity ? fmtDate(c.maturity) : 'T + 90 DAYS';
    const stamp = $('certStamp');
    stamp.textContent = cert ? 'SEALED' : 'SPECIMEN';
    stamp.classList.toggle('sealed', !!cert);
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

  /* ---------- price ---------- */

  async function fetchSolPrice() {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd', { signal: ctrl.signal });
      clearTimeout(timer);
      const data = await res.json();
      const price = Number(data?.solana?.usd);
      if (price > 0) { state.solUsd = price; updateUI(); }
    } catch (_) { /* fallback mark */ }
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
        mintBtn.textContent = 'Connect wallet to inscribe';
        mintBtn.disabled = false;
      } else if (state.balance != null && state.balance * 1e9 < totalLamports() + 100000) {
        mintBtn.textContent = 'Insufficient SOL';
        mintBtn.disabled = true;
      } else {
        mintBtn.textContent = `Inscribe ${state.qty} · ${solStr(CONFIG.ticketSol * state.qty)}`;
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
    $('copyContractBtn')?.addEventListener('click', () => copyText(CONFIG.treasury));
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
        out.innerHTML = `<strong>${escapeHtml(a.ticker)}</strong> · ${d.units} share units · ${escapeHtml(a.full)}`;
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
    fetchSolPrice();
    window.setTimeout(tryAutoConnect, 300);
  }

  // Expose a small, read-only surface for debugging and verification.
  window.CapTable = {
    CONFIG,
    drawFromSeed,
    sha256Hex,
    holderName,
    getState: () => ({ ...state })
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
