import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useSetupPendente } from "@/hooks/useSetupPendente";
import type { AppRole } from "@/types/auth";
import { useEffect, useState } from "react";

/**
 * Teto de espera pelo perfil. Se a carga demorar mais que isso (rede ruim,
 * backend fora), o app renderiza otimista como antes em vez de segurar a tela.
 */
const PERFIL_TIMEOUT_MS = 4000;

export function ProtectedRoute({
  children, allowedRoles, allowUnapproved = false, skipSetupGuard = false,
}: {
  children: React.ReactNode;
  allowedRoles?: AppRole[];
  allowUnapproved?: boolean;
  /** A própria /setup (e o que precisa abrir com o setup pendente) passa `true`. */
  skipSetupGuard?: boolean;
}) {
  const { user, isLoading, isApproved, isActive, role, profile, profileSettled, signOut } = useAuth();
  const setup = useSetupPendente();

  useEffect(() => {
    if (!isLoading && user && profile && !isActive) signOut();
  }, [isLoading, user, profile, isActive, signOut]);

  // Espera o perfil resolver antes de liberar as telas: sem org_id, qualquer
  // submit cai no "Organização não carregada" (a causa raiz dos e2e flaky e do
  // clique rápido em conexão lenta). Só acontece no primeiro load da aba, com o
  // mesmo placeholder neutro do check de sessão: navegação entre rotas não
  // passa por aqui de novo porque o perfil fica no contexto.
  // O mesmo vale para a organização do admin: sem saber se o setup terminou,
  // o dashboard piscaria antes de o onboarding entrar.
  const aguardandoPerfil = !isLoading && !!user && (!profileSettled || (!skipSetupGuard && setup.carregando));
  const [esperaExpirou, setEsperaExpirou] = useState(false);
  useEffect(() => {
    if (!aguardandoPerfil) return;
    const timer = setTimeout(() => setEsperaExpirou(true), PERFIL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [aguardandoPerfil]);

  if (isLoading) {
    // Neutral, flash-free placeholder while the first session check resolves.
    // No text/spinner so route changes never flicker.
    return <div className="min-h-screen" style={{ background: "var(--via-bg)" }} aria-hidden />;
  }

  if (!user) return <Navigate to="/auth" replace />;

  if (aguardandoPerfil && !esperaExpirou) {
    return <div className="min-h-screen" style={{ background: "var(--via-bg)" }} aria-hidden />;
  }

  // Daqui em diante o perfil resolveu (ou o teto de espera venceu e rendemos
  // otimista). Approval/active checks below only run once profile is available.
  if (profile && !isActive) return <Navigate to="/auth" replace />;
  if (profile && !isApproved && !allowUnapproved) return <Navigate to="/pending-approval" replace />;
  if (allowedRoles && (!role || !allowedRoles.includes(role))) {
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="text-center max-w-md space-y-2">
          <h1 className="text-2xl font-semibold">Acesso Negado</h1>
          <p className="text-muted-foreground">
            Você não tem permissão para acessar esta página.
          </p>
        </div>
      </div>
    );
  }

  // O onboarding é a entrada da plataforma: admin com setup pendente vai para
  // /setup em vez do app. "Continuar depois" libera esta aba (useSetupPendente).
  if (!skipSetupGuard && setup.pendente) return <Navigate to="/setup" replace />;

  return <>{children}</>;
}
