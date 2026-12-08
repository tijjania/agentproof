"use client";
import { useEffect, useState } from "react";
import { api, CHAIN_ID } from "../lib/api";
import { useConnectedWallet, useInjectedWalletAvailable } from "../lib/client-state";
import { connectDemoWallet, connectInjectedWallet, disconnectWallet } from "../lib/wallet";

export function TopBar() {
  const wallet = useConnectedWallet();
  const hasInjected = useInjectedWalletAvailable();
  const [online, setOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.metaearthStatus()
      .then(() => setOnline(true))
      .catch(() => setOnline(false));
  }, []);

  async function connect(injected: boolean) {
    setBusy(true);
    setErr("");
    try {
      await (injected ? connectInjectedWallet() : connectDemoWallet());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Wallet connection failed.");
    } finally {
      setBusy(false);
    }
  }

  function disconnect() {
    disconnectWallet();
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
