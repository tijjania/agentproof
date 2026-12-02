import type { Metadata } from "next";
import "./globals.css";
import { TopBar } from "./TopBar";

export const metadata: Metadata = {
  title: "AgentProof — Trust Infrastructure for Autonomous AI Agents",
  description:
    "Register AI agents, verify ownership, monitor activity, anchor records on Meta Earth, and enforce multi-owner approvals.",
};

const NAV: { section: string; links: { href: string; label: string }[] }[] = [
  {
    section: "Monitor",
    links: [
      { href: "/", label: "Overview" },
      { href: "/agents", label: "Agents" },
      { href: "/reputation", label: "Reputation" },
      { href: "/activity", label: "Activity" },
    ],
  },
  {
    section: "Governance",
    links: [
      { href: "/approvals", label: "Approvals" },
      { href: "/risk", label: "Risk Alerts" },
      { href: "/blockchain", label: "Blockchain" },
    ],
  },
  {
    section: "Account",
    links: [
      { href: "/settings", label: "Settings" },
      { href: "/api-docs", label: "API Docs" },
    ],
  },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <div className="logo">Agent<span>Proof</span></div>
            <div className="logo-sub">Trust infrastructure for AI agents</div>
            <nav className="nav">
              {NAV.map((group) => (
                <div key={group.section} style={{ display: "contents" }}>
                  <div className="nav-section">{group.section}</div>
                  {group.links.map((l) => (
                    <a key={l.href} href={l.href}>{l.label}</a>
                  ))}
                </div>
              ))}
            </nav>
            <div className="sidebar-foot">
              Meta Earth Testnet<br />Chain mechain_400-1<br />HARBOR Hackathon 2026
            </div>
          </aside>
          <div className="main">
            <TopBar />
            <main className="content">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
