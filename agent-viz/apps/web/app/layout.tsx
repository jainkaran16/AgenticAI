import "./globals.css";
import type { Metadata } from "next";
import NavLinks from "./components/NavLinks";
import VersionSwitch from "./components/VersionSwitch";
import BrandLink from "./components/BrandLink";

export const metadata: Metadata = {
  title: "Agent Trajectory Visual Analytics",
  description: "Trace sensemaking dashboard",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="page-glow page-glow-left" />
        <div className="page-glow page-glow-right" />
        <header className="app-header">
          <nav className="container app-nav">
            <div className="brand-wrap">
              <BrandLink />
              <span className="brand-badge">Trajectory Analytics</span>
            </div>
            <NavLinks />
            <VersionSwitch />
          </nav>
        </header>
        <div className="app-shell">{children}</div>
      </body>
    </html>
  );
}
