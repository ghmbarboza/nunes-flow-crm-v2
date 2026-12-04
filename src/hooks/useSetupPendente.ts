import { useAuth } from "@/hooks/useAuth";
import { useOrganization } from "@/hooks/useSetup";

/**
 * O onboarding é a entrada da plataforma: admin com `setup_completed` falso
 * cai em /setup ao entrar no app. "Continuar depois" libera o app só nesta
 * aba (sessionStorage): fechar o navegador e voltar traz o onboarding de
 * novo, até ele ser concluído — e Configurações › Primeiros passos reabre.
 */
const CHAVE_DISPENSADO = "via:setup-dispensado";

export function setupDispensado(): boolean {
  try { return window.sessionStorage.getItem(CHAVE_DISPENSADO) === "1"; } catch { return false; }
}
export function dispensarSetup() {
  try { window.sessionStorage.setItem(CHAVE_DISPENSADO, "1"); } catch { /* sem storage, sem memória: o guard volta a valer */ }
}
export function retomarSetup() {
  try { window.sessionStorage.removeItem(CHAVE_DISPENSADO); } catch { /* idem */ }
}

export function useSetupPendente(): { pendente: boolean; carregando: boolean } {
  const { isAdmin } = useAuth();
  const { data: org, isLoading } = useOrganization();
  if (!isAdmin) return { pendente: false, carregando: false };
  return {
    carregando: isLoading,
    pendente: !!org && org.setup_completed !== true && !setupDispensado(),
  };
}
