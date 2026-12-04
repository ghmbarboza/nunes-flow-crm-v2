import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { AssistenteProvider } from "@/components/assistente/AssistenteContext";
import { AssistentePainel } from "@/components/assistente/AssistentePainel";
import { BrilhoDeAcao } from "@/components/assistente/BrilhoDeAcao";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { CascaLayout } from "@/components/casca/CascaLayout";
import { Inicio } from "@/components/casca/Inicio";
import { SoAdmin } from "@/components/casca/SoAdmin";
import { TourProvider } from "@/components/casca/tour/TourProvider";
import { VooSimboloProvider } from "@/components/via/simbolo";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { PageSkeleton } from "@/components/PageSkeleton";
import { VoltaDoOauth } from "@/components/VoltaDoOauth";
import { supabase } from "@/integrations/supabase/client";
import { CAMINHO_DOS_CONTATOS_POR_PONTUACAO } from "@/lib/pontuacao";
import AuthPage from "./pages/AuthPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import PendingApprovalPage from "./pages/PendingApprovalPage";
import NotFound from "./pages/NotFound";

const PublicFormPage = lazy(() => import("./pages/PublicFormPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const ContactsPage = lazy(() => import("./pages/ContactsPage"));
const ContactDetailPage = lazy(() => import("./pages/ContactDetailPage"));
const CompaniesPage = lazy(() => import("./pages/CompaniesPage"));
const DealsPage = lazy(() => import("./pages/DealsPage"));
const DealDetailPage = lazy(() => import("./pages/DealDetailPage"));
const TasksPage = lazy(() => import("./pages/TasksPage"));
const AgendaPage = lazy(() => import("./pages/AgendaPage"));
const VozPage = lazy(() => import("./pages/VozPage"));
const ProductsPage = lazy(() => import("./pages/ProductsPage"));
const WhatsAppPage = lazy(() => import("./pages/WhatsAppPage"));
const InboxPage = lazy(() => import("./pages/InboxPage"));
const EmailTemplatesPage = lazy(() => import("./pages/EmailTemplatesPage"));
const SalesGoalsPage = lazy(() => import("./pages/SalesGoalsPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const HelpPage = lazy(() => import("./pages/HelpPage"));
const SetupPage = lazy(() => import("@/pages/SetupPage"));
const ConexaoZernioPage = lazy(() => import("@/pages/ConexaoZernioPage"));
const StudioIntegracaoPage = lazy(() => import("@/pages/StudioIntegracaoPage"));
const ConectarSistemaPage = lazy(() => import("@/pages/ConectarSistemaPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});

function TriggerHealthCheck() {
  useEffect(() => {
    const checked = sessionStorage.getItem("auth_trigger_checked");
    if (checked) return;
    supabase.functions
      .invoke("ensure-auth-trigger")
      .then(({ data, error }) => {
        sessionStorage.setItem("auth_trigger_checked", "1");
        if (error || !(data as { ok?: boolean })?.ok) {
          console.warn(
            "[Auth Setup] Trigger check failed:",
            error || (data as { message?: string })?.message,
          );
        }
      })
      .catch((err) => console.warn("[Auth Setup]", err));
  }, []);
  return null;
}

/** Redirect que mantém a query string (ex.: /library?categoria=followup). */
function RedirecionarPreservandoBusca({ para }: { para: string }) {
  const { search } = useLocation();
  return <Navigate to={{ pathname: para, search }} replace />;
}

/** Toda página lazy entra por aqui: erro de render vira tela explicada, carregamento vira skeleton. */
function Page({ name, children }: { name: string; children: ReactNode }) {
  return (
    <ErrorBoundary moduleName={name}>
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

/** As rotas do app (exportadas para o teste da rota de layout da casca). */
export function RotasDoApp() {
  return (
    <Routes>
      <Route path="/" element={<ProtectedRoute><Inicio /></ProtectedRoute>} />
      <Route path="/auth" element={<AuthPage />} />
      {/* Redefinição de senha via link de email: público, fora do AppLayout. */}
      <Route path="/auth/reset-password" element={<ResetPasswordPage />} />

      {/* Público: sem autenticação e sem sidebar. */}
      <Route path="/f/:slug" element={
        <Page name="Formulário de captura"><PublicFormPage /></Page>
      } />

      {/* A volta do login do Zernio (aba aberta pelo "Conectar"): público e
          fora do guard do setup — só lê o resultado, avisa a aba de origem
          e se fecha. Ver src/lib/conexaoZernio.ts. */}
      <Route path="/conexao/zernio" element={
        <Page name="Conexão do canal"><ConexaoZernioPage /></Page>
      } />

      <Route path="/pending-approval" element={
        <ProtectedRoute allowUnapproved><PendingApprovalPage /></ProtectedRoute>
      } />

      {/* O onboarding da plataforma: página inteira, sem a casca do app.
          Admin com setup pendente é levado para cá pelo guard; /onboarding
          e "Refazer" nas Configurações continuam apontando para /setup. */}
      {/* Implementação (no código, o "Studio de integração"): tela cheia como o
          onboarding, só admin (a página redireciona quem não é). O destino que
          ela cria vive em Webhooks. O endereço antigo leva para o novo, com a busca. */}
      <Route path="/integracoes/implementacao" element={
        <ProtectedRoute><Page name="Implementação"><StudioIntegracaoPage /></Page></ProtectedRoute>
      } />
      <Route path="/integracoes/studio" element={<RedirecionarPreservandoBusca para="/integracoes/implementacao" />} />
      {/* Conectar o sistema da empresa (Bling, Omie, Tiny ou outro): a conversa
          com a assistente, em tela cheia como o onboarding. Só admin (a página
          leva quem não é para o painel). Volta da autorização do sistema com
          &oauth_state e &oauth_code (a página chama conexao-oauth finalizar)
          ou &erro=<motivo>. Abre com o setup pendente (skipSetupGuard): o
          cartão "Outros" dos Primeiros passos traz a pessoa para cá antes de
          ela terminar o onboarding, e a conversa a devolve ao /setup. */}
      <Route path="/integracoes/conectar" element={
        <ProtectedRoute skipSetupGuard><Page name="Conectar o sistema"><ConectarSistemaPage /></Page></ProtectedRoute>
      } />
      <Route path="/onboarding" element={<Navigate to="/setup" replace />} />
      <Route path="/setup" element={
        <ProtectedRoute skipSetupGuard><Page name="Configuração inicial"><SetupPage /></Page></ProtectedRoute>
      } />

      {/* A plataforma: uma rota de layout com a casca (menu, topo, dock,
          tour, chegada). A casca fica montada enquanto a pessoa troca de
          tela; o guard roda uma vez aqui, e só Configurações pede papel. */}
      <Route element={<ProtectedRoute><CascaLayout /></ProtectedRoute>}>
        {/* CRM */}
        <Route path="/dashboard" element={<Page name="Dashboard"><DashboardPage /></Page>} />
        <Route path="/contacts" element={<Page name="Contatos"><ContactsPage /></Page>} />
        <Route path="/contacts/:id" element={<Page name="Contato"><ContactDetailPage /></Page>} />
        <Route path="/companies" element={<Page name="Empresas"><CompaniesPage /></Page>} />
        <Route path="/deals" element={<Page name="Negócios"><DealsPage /></Page>} />
        <Route path="/deals/:id" element={<Page name="Negócio"><DealDetailPage /></Page>} />
        <Route path="/tasks" element={<Page name="Tarefas"><TasksPage /></Page>} />
        <Route path="/agenda" element={<Page name="Agenda"><AgendaPage /></Page>} />
        <Route path="/voz" element={<Page name="Voz"><VozPage /></Page>} />
        <Route path="/products" element={<Page name="Produtos/Serviços"><ProductsPage /></Page>} />

        {/* Atendimento */}
        <Route path="/whatsapp" element={<Page name="Conversas"><WhatsAppPage /></Page>} />
        <Route path="/inbox" element={<Page name="E-mail"><InboxPage /></Page>} />
        <Route path="/email-templates" element={<Page name="Modelos de e-mail"><EmailTemplatesPage /></Page>} />

        {/* Analytics */}
        <Route path="/sales-goals" element={<Page name="Metas"><SalesGoalsPage /></Page>} />
        {/* 24/11/2026: a pontuação saiu do menu (docs/spec-ux-analises.md). O endereço
            antigo abre Contatos na ordem da pontuação; as regras estão em Configurações. */}
        <Route path="/lead-scoring" element={<Navigate to={CAMINHO_DOS_CONTATOS_POR_PONTUACAO} replace />} />

        {/* Configurações: só admin (app_role), como antes da casca. O guard da
            rota de layout já rodou; aqui só o papel, com o aviso dentro da casca. */}
        <Route path="/settings/*" element={
          <SoAdmin><Page name="Configurações"><SettingsPage /></Page></SoAdmin>
        } />
        <Route path="/help" element={<Page name="Ajuda"><HelpPage /></Page>} />

        {/* Os endereços antigos redirecionam dentro da casca: ela não remonta
            (o tour em andamento, o menu recolhido e a rolagem continuam). */}
        {/* Unificação de 2026-08-18: Atividades e Tarefas eram duas entradas
            para a mesma tabela. Sobrou /tasks, com filtro de tipo. */}
        <Route path="/activities" element={<Navigate to="/tasks" replace />} />
        {/* Campanhas: /whatsapp/campaigns (até 07/2026), /campaigns (até 17/09/2026)
            e agora aba de Configurações. Os redirects preservam links salvos. */}
        <Route path="/whatsapp/campaigns" element={<Navigate to="/settings/campaigns" replace />} />

        {/* Campanhas e Biblioteca viraram abas de Configurações (17/09/2026).
            A Biblioteca preserva o ?categoria= dos atalhos dos empty states. */}
        <Route path="/campaigns" element={<Navigate to="/settings/campaigns" replace />} />
        <Route path="/library" element={<RedirecionarPreservandoBusca para="/settings/library" />} />
        {/* Reorganização final do sidebar (2026-07-31): automações, sequências
            e equipe viraram abas de Configurações. Redirects preservam links. */}
        <Route path="/automations" element={<Navigate to="/settings/automations" replace />} />
        {/* Reorganização de 2026-07-31: o follow-up mora inteiro em
            Configurações > Automações > Cadências (régua + execuções). O redirect
            preserva links salvos da rota antiga. */}
        <Route path="/followup" element={<Navigate to="/settings/automations?secao=cadencias" replace />} />
        <Route path="/email-sequences" element={<Navigate to="/settings/automations?secao=cadencias" replace />} />

        {/* 14/10/2026: Relatórios entrou no Dashboard (mesmos números em duas
            telas). O redirect preserva links salvos da rota antiga. */}
        <Route path="/reports" element={<Navigate to="/dashboard" replace />} />
        {/* Sem allowedRoles: aquele filtro é por app_role (admin|member) e
            barraria gerente/diretor, que precisam supervisionar. A própria
            página checa crm_role e mostra o aviso de acesso restrito. */}
        <Route path="/team" element={<Navigate to="/settings/team" replace />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <TriggerHealthCheck />
          {/* Volta do Gmail e do Nylas (SEG-9): termina a conexão em qualquer rota, antes dos guards. */}
          <VoltaDoOauth />
          {/* O símbolo em voo e o tour ficam acima das rotas: o símbolo continua
              na tela quando a rota troca (conta → onboarding → plataforma), e o
              topo, o botão do canto e a chegada leem o mesmo tour. */}
          <VooSimboloProvider>
          <TourProvider>
          {/* Assistente montado uma vez acima das rotas: não fecha ao navegar pelos links das respostas. */}
          <AssistenteProvider>
          <RotasDoApp />
          <AssistentePainel />
          <BrilhoDeAcao />
          </AssistenteProvider>
          </TourProvider>
          </VooSimboloProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
