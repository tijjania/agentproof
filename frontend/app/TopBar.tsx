"use client";
import { useEffect, useState } from "react";
import { api, getWallet, CHAIN_ID } from "../lib/api";
import { connectDemoWallet, connectInjectedWallet, disconnectWallet, hasInjectedWallet } from "../lib/wallet";

export function TopBar() {
  const [wallet, setWalletState] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Whether an injected wallet (MetaMask) exists. MUST NOT be read during
  // render: on the server window.ethereum is absent, but on a client with
  // MetaMask it exists — rendering the "Connect Wallet" button only on the
  // client produced a different first render from the server HTML, i.e. a
  // React hydration mismatch (#418/#423/#425) on every page. It starts
  // false on both sides and is set in an effect after hydration.
  const [hasInjected, setHasInjected] = useState(false);

  useEffect(() => {
    setWalletState(getWallet());
    setHasInjected(hasInjectedWallet());
    api.metaearthStatus()
      .then(() => setOnline(true))
      .catch(() => setOnline(false));
  }, []);

  async function connect(injected: boolean) {
    setBusy(true);
    setErr("");
    try {
      const w = injected ? await connectInjectedWallet() : await connectDemoWallet();
      setWalletState(w.address);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Wallet connection failed.");
    } finally {
      setBusy(false);
    }
  }

  function disconnect() {
    disconnectWallet();
    setWalletState(null);
  }

  return (
    <header className="topbar">
      <span className={`network-badge ${online === false ? "offline" : ""}`}>
        <span className="dot" />
        {online === false ? "Backend offline" : "Meta Earth Testnet"} • {CHAIN_ID}
      </span>
      <div className="wallet-area">
        {err ? <span className="muted small">{err}</span> : null}
        {wallet ? (
          <>
            <span className="wallet-addr" title={wallet}>{wallet.slice(0, 6)}…{wallet.slice(-4)}</span>
            <button className="btn btn-small" onClick={disconnect}>Disconnect</button>
          </>
        ) : (
          <>
            {hasInjected ? (
              <button className="btn btn-primary btn-small" disabled={busy} onClick={() => connect(true)}>
                {busy ? "Connecting…" : "Connect Wallet"}
              </button>
            ) : null}
            <button className="btn btn-small" disabled={busy} onClick={() => connect(false)}>
              Demo wallet
            </button>
          </>
        )}
      </div>
    </header>
  );
}
