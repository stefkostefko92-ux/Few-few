// frontend/src/components/PublicPageLayout.jsx
// Shared chrome for the public, unauthenticated content pages under /compare
// and /guides (Level-2 growth pages — PRODUCT_ROADMAP.md). Same header/footer
// pattern as StatusPage.jsx and PublicCommandsPage.jsx (logo + breadcrumb,
// footer with the Carbon Stealth attribution and legal links), pulled into
// one place so it does not drift across four near-identical pages.
import SupremeLogo, { SupremeWordmark } from "./SupremeLogo";
import { botInviteUrl } from "../lib/invite";

const BOT_INVITE_URL = botInviteUrl();

export default function PublicPageLayout({ crumb, children, maxWidth = "max-w-4xl" }) {
  return (
    <div className="min-h-screen bg-transparent flex flex-col">
      <div className={`${maxWidth} mx-auto py-12 px-6 w-full flex-1`}>
        {/* На тесен телефон (320px) бутоните слизат на следващ ред, вместо да смачкат пътя до
            дума на ред („features / ticket / system“ — одит на устройствата, 16.12.2026). */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
          <a href="/" className="flex items-center gap-3 group min-w-0">
            <SupremeLogo size={36} />
            <div className="flex flex-col leading-tight">
              <SupremeWordmark className="text-base" />
              {crumb && (
                <span className="text-cs-dim text-xs whitespace-nowrap">
                  / {crumb}
                </span>
              )}
            </div>
          </a>
          <div className="flex items-center gap-2">
            <a href={BOT_INVITE_URL} className="cs-btn-secondary cs-btn-sm no-underline">Invite</a>
            <a href="/dashboard" className="cs-btn-primary cs-btn-sm no-underline">Dashboard</a>
          </div>
        </div>

        {children}
      </div>

      <footer className="border-t border-cs-border bg-cs-bg mt-12">
        <div className={`${maxWidth} mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4`}>
          <div className="flex items-center gap-3">
            <SupremeLogo size={28} />
            <div className="flex flex-col leading-tight">
              <SupremeWordmark className="text-sm" />
              <span className="text-xs text-cs-dim">
                Created and Designed by{" "}
                <a
                  href="https://carbonstealth.eu"
                  target="_blank"
                  rel="noopener"
                  className="text-cs-cyan underline"
                >
                  Carbon Stealth VCC
                </a>
              </span>
            </div>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-cs-dim">
            <a href="/"          className="hover:text-cs-cyan transition-colors">Home</a>
            <a href="/features"  className="hover:text-cs-cyan transition-colors">Features</a>
            <a href="/docs"      className="hover:text-cs-cyan transition-colors">Docs</a>
            <a href="/commands"  className="hover:text-cs-cyan transition-colors">Commands</a>
            <a href="/terms"     className="hover:text-cs-cyan transition-colors">Terms</a>
            <a href="/privacy"   className="hover:text-cs-cyan transition-colors">Privacy</a>
            <a href="/dpa"       className="hover:text-cs-cyan transition-colors">DPA</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

export { BOT_INVITE_URL };
