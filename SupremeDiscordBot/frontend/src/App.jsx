// frontend/src/App.jsx
import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { QUERY_OPTIONS } from "./lib/queryOptions.js";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { I18nProvider } from "./contexts/I18nContext";
import { ToastProvider } from "./contexts/ToastContext";
import CookieConsent from "./components/CookieConsent";

// Eager: the landing page is the LCP-critical entry point — keep it in the
// main chunk. Everything else is code-split so the public landing loads fast
// (Core Web Vitals are a Google ranking signal).
import Login from "./pages/Login";

const LandingLocalized = lazy(() => import("./pages/LandingLocalized"));
const TermsPage = lazy(() => import("./pages/TermsPage"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage"));
const CookiesPage = lazy(() => import("./pages/CookiesPage"));
const EulaPage = lazy(() => import("./pages/EulaPage"));
const DpaPage = lazy(() => import("./pages/DpaPage"));
const AccessibilityPage = lazy(() => import("./pages/AccessibilityPage"));
const StatusPage = lazy(() => import("./pages/StatusPage"));
const PublicCommandsPage = lazy(() => import("./pages/PublicCommandsPage"));
// Growth Level-2 content pages (docs/PRODUCT_ROADMAP.md) — public, no auth.
const CompareTicketToolPage = lazy(() => import("./pages/CompareTicketToolPage"));
const CompareAppyPage = lazy(() => import("./pages/CompareAppyPage"));
const BestTicketBotGuidePage = lazy(() => import("./pages/BestTicketBotGuidePage"));
const GdprDiscordBotGuidePage = lazy(() => import("./pages/GdprDiscordBotGuidePage"));
const PanelSetupGuidePage = lazy(() => import("./pages/PanelSetupGuidePage"));
// /features и /features/:slug — страници по функция (src/data/featurePages.js).
const FeaturePage = lazy(() => import("./pages/FeaturePage"));
const FeaturesHubPage = lazy(() => import("./pages/FeaturePage").then((m) => ({ default: m.FeaturesHubPage })));
// /docs и /docs/:slug — ръководствата за клиенти (src/data/docsPages.js).
const DocsPage = lazy(() => import("./pages/DocsPage"));
const DocsHubPage = lazy(() => import("./pages/DocsPage").then((m) => ({ default: m.DocsHubPage })));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));

const Layout = lazy(() => import("./components/Layout"));
const PrivacySettingsPage = lazy(() => import("./pages/PrivacySettingsPage"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const ServerHome = lazy(() => import("./pages/ServerHome"));
const PanelsPage = lazy(() => import("./pages/PanelsPage"));
const FormsPage = lazy(() => import("./pages/FormsPage"));
const TicketsPage = lazy(() => import("./pages/TicketsPage"));
const ApplicationsPage = lazy(() => import("./pages/ApplicationsPage"));
const PremiumPage = lazy(() => import("./pages/PremiumPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
const SecurityPage = lazy(() => import("./pages/SecurityPage"));
const MfaGate = lazy(() => import("./components/MfaGate"));
const VerificationPage = lazy(() => import("./pages/VerificationPage"));
const CommandsPage = lazy(() => import("./pages/CommandsPage"));
const GamePage = lazy(() => import("./pages/GamePage"));
const PollsGiveawaysPage = lazy(() => import("./pages/PollsGiveawaysPage"));
const MessagesPage = lazy(() => import("./pages/MessagesPage"));
const WelcomeRolesPage = lazy(() => import("./pages/WelcomeRolesPage"));
const BaitPage = lazy(() => import("./pages/BaitPage"));
const ActivityLogPage = lazy(() => import("./pages/ActivityLogPage"));
const BackupsPage = lazy(() => import("./pages/BackupsPage"));
const MyBackupsPage = lazy(() => import("./pages/MyBackupsPage"));
const WebhooksPage = lazy(() => import("./pages/WebhooksPage"));
const KnowledgeBasePage = lazy(() => import("./pages/KnowledgeBasePage"));
const TagsPage = lazy(() => import("./pages/TagsPage"));
const TempRolesPage = lazy(() => import("./pages/TempRolesPage"));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage"));
const ApiKeysPage = lazy(() => import("./pages/ApiKeysPage"));

// Запазена отметка към преместена страница отваря новата, не „404“.
function MovedRoute({ to }) {
  const { serverId } = useParams();
  return <Navigate to={`/dashboard/${serverId}/${to}`} replace />;
}

const queryClient = new QueryClient({ defaultOptions: QUERY_OPTIONS });

function Spinner() {
  return (
    <div className="flex items-center justify-center min-h-screen bg-cs-bg">
      <div className="w-8 h-8 border-2 border-cs-cyan border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/" replace />;
  return children;
}

function RequireSuperUser({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!["MAIN_OWNER", "SUPER_USER"].includes(user?.globalRole)) {
    return <Navigate to="/dashboard" replace />;
  }
  // v3.4 — staff без записан втори фактор отива да го запише; с незаписана
  // в сесията проверка — минава през предизвикателството (MfaGate).
  if (user?.mfa?.enrollmentRequired) return <Navigate to="/dashboard/security?enroll=1" replace />;
  return <MfaGate>{children}</MfaGate>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* I18nProvider ЧЕТЕ user.language от AuthProvider → вътре е */}
        <I18nProvider>
        <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<Spinner />}>
            <Routes>
              <Route path="/" element={<Login />} />

              {/* Localized landing pages — keep in sync with LANDING_LOCALES
                  (components/Seo.jsx) and public/sitemap.xml hreflang. */}
              <Route path="/bg" element={<LandingLocalized locale="bg" />} />
              <Route path="/de" element={<LandingLocalized locale="de" />} />
              <Route path="/es" element={<LandingLocalized locale="es" />} />
              <Route path="/fr" element={<LandingLocalized locale="fr" />} />
              <Route path="/it" element={<LandingLocalized locale="it" />} />
              <Route path="/nl" element={<LandingLocalized locale="nl" />} />
              <Route path="/pl" element={<LandingLocalized locale="pl" />} />

              <Route path="/dashboard" element={<RequireAuth><Layout /></RequireAuth>}>
                <Route index element={<Dashboard />} />
                <Route path=":serverId" element={<ServerHome />} />
                <Route path=":serverId/panels" element={<PanelsPage />} />
                <Route path=":serverId/forms" element={<FormsPage />} />
                <Route path=":serverId/tickets" element={<TicketsPage />} />
                <Route path=":serverId/applications" element={<ApplicationsPage />} />
                <Route path=":serverId/verification" element={<VerificationPage />} />
                <Route path=":serverId/bait" element={<BaitPage />} />
                <Route path=":serverId/activity-log" element={<ActivityLogPage />} />
                <Route path=":serverId/backups" element={<BackupsPage />} />
                <Route path=":serverId/welcome" element={<WelcomeRolesPage />} />
                <Route path=":serverId/temp-roles" element={<TempRolesPage />} />
                <Route path=":serverId/polls" element={<PollsGiveawaysPage />} />
                <Route path=":serverId/messages" element={<MessagesPage />} />
                {/* Старият адрес пренасочва към новия: „Автоматизация“ е разделена
                    на три страници (менюто по задачи, 12.11.2026). */}
                <Route path=":serverId/automation" element={<MovedRoute to="polls" />} />
                <Route path=":serverId/commands" element={<CommandsPage />} />
                <Route path=":serverId/webhooks" element={<WebhooksPage />} />
                <Route path=":serverId/kb" element={<KnowledgeBasePage />} />
                <Route path=":serverId/tags" element={<TagsPage />} />
                <Route path=":serverId/analytics" element={<AnalyticsPage />} />
                <Route path=":serverId/apikeys" element={<ApiKeysPage />} />
                <Route path=":serverId/premium" element={<PremiumPage />} />
                <Route path=":serverId/settings" element={<SettingsPage />} />
                <Route path=":serverId/game" element={<GamePage />} />
                <Route path="privacy-settings" element={<PrivacySettingsPage />} />
                <Route path="security" element={<SecurityPage />} />
                <Route path="backups" element={<MyBackupsPage />} />
                <Route
                  path="admin"
                  element={<RequireSuperUser><AdminPage /></RequireSuperUser>}
                />
              </Route>

              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/cookies" element={<CookiesPage />} />
              <Route path="/eula" element={<EulaPage />} />
              <Route path="/dpa" element={<DpaPage />} />
              <Route path="/accessibility" element={<AccessibilityPage />} />
              <Route path="/status" element={<StatusPage />} />
              <Route path="/commands" element={<PublicCommandsPage />} />

              {/* Growth Level-2 content pages (docs/PRODUCT_ROADMAP.md) — public. */}
              <Route path="/compare/ticket-tool-alternative" element={<CompareTicketToolPage />} />
              <Route path="/compare/appy-alternative" element={<CompareAppyPage />} />
              <Route path="/guides/best-discord-ticket-bot" element={<BestTicketBotGuidePage />} />
              <Route path="/guides/gdpr-discord-bot" element={<GdprDiscordBotGuidePage />} />
              <Route path="/guides/ticket-panel-setup" element={<PanelSetupGuidePage />} />
              {/* Страници по функция — маршрутите се извеждат от FEATURE_PAGES; неизвестен slug → 404. */}
              <Route path="/docs" element={<DocsHubPage />} />
              <Route path="/docs/:slug" element={<DocsPage />} />
              <Route path="/features" element={<FeaturesHubPage />} />
              <Route path="/features/:slug" element={<FeaturePage />} />
              {/* Catch-all */}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          <CookieConsent />
        </BrowserRouter>
        </ToastProvider>
        </I18nProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
