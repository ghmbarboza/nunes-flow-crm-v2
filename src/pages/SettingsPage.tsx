import { useEffect, type ComponentType } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { AppShell } from "@/components/AppShell";
import { EntradaDasConfiguracoes } from "@/components/settings/EntradaDasConfiguracoes";
import { PaginaDeConfiguracao } from "@/components/settings/PaginaDeConfiguracao";
import { podeAbrir, rotaDasConfiguracoes, type ItemDasConfiguracoes } from "@/components/settings/catalogo";
import { esquecerRolagemDaEntrada } from "@/components/settings/rolagem";
import PerfilSettings from "@/components/settings/PerfilSettings";
import EmpresaSettings from "@/components/settings/EmpresaSettings";
import UsuariosSettings from "@/components/settings/UsuariosSettings";
import NotificationsTab from "@/components/settings/NotificationsTab";
import FunilSettings from "@/components/settings/FunilSettings";
import CaptureFormsSettings from "@/components/settings/CaptureFormsSettings";
import ImportacaoSettings from "@/components/settings/ImportacaoSettings";
import CanaisSettings from "@/components/settings/CanaisSettings";
import AISettings from "@/components/settings/AISettings";
import AgendaSettings from "@/components/settings/AgendaSettings";
import AtendimentoSettings from "@/components/settings/AtendimentoSettings";
import EmailSettings from "@/components/settings/EmailSettings";
import AutomationsTab from "@/components/settings/AutomationsTab";
import CampaignsPage from "@/pages/CampaignsPage";
import LibraryPage from "@/pages/LibraryPage";
import IntegrationsTab from "@/components/settings/IntegrationsTab";
import ApiSettings from "@/components/settings/ApiSettings";
import PontuacaoSettings from "@/components/settings/pontuacao/PontuacaoSettings";
import PrimeirosPassosSettings from "@/components/settings/PrimeirosPassosSettings";
import { useAuth } from "@/hooks/useAuth";

/** O conteúdo de cada item. A moldura (voltar, título) é da PaginaDeConfiguracao. */
const CONTEUDO: Record<ItemDasConfiguracoes, ComponentType> = {
  perfil: PerfilSettings,
  empresa: EmpresaSettings,
  team: UsuariosSettings,
  notifications: NotificationsTab,
  funil: FunilSettings,
  capture: CaptureFormsSettings,
  importacao: ImportacaoSettings,
  pontuacao: PontuacaoSettings,
  canais: CanaisSettings,
  ia: AISettings,
  agenda: AgendaSettings,
  atendimento: AtendimentoSettings,
  email: EmailSettings,
  automations: AutomationsTab,
  campaigns: CampaignsPage,
  library: LibraryPage,
  integrations: IntegrationsTab,
  api: ApiSettings,
  inicio: PrimeirosPassosSettings,
};

/**
 * Configurações, uma página dentro da outra (docs/spec-ux-configuracoes.md): `/settings`
 * é a entrada, com os grupos e um cartão por item; `/settings/<item>` é a página do item,
 * com "Configurações" para voltar. Os endereços antigos redirecionam (catalogo.ts).
 */
export default function SettingsPage() {
  const { isAdmin } = useAuth();
  const { pathname, search, hash } = useLocation();
  const rota = rotaDasConfiguracoes(pathname, search, hash);
  // Fica montada entre a entrada e os itens: ao sair de /settings/*, a volta guardada some
  // (a entrada aberta de novo, vinda de outra tela, abre no topo).
  useEffect(() => esquecerRolagemDaEntrada, []);

  if (rota.tipo === "redirecionar") return <Navigate to={rota.para} replace />;

  if (rota.tipo === "entrada") {
    return (
      <AppShell>
        <EntradaDasConfiguracoes ehAdmin={isAdmin} />
      </AppShell>
    );
  }

  const Conteudo = CONTEUDO[rota.item];
  return (
    <AppShell>
      {/* A chave remonta a moldura a cada item: a entrada animada, o topo da página e o foco no título valem para cada um. */}
      <PaginaDeConfiguracao key={rota.item} item={rota.item}>
        {podeAbrir(rota.item, isAdmin) ? (
          <Conteudo />
        ) : (
          // O item de administrador aberto por quem é da equipe (um link antigo): o aviso no lugar da página vazia.
          <p className="text-sm" style={{ color: "var(--via-tinta)" }} data-testid="settings-so-admin">
            Esta parte é só para administradores.
          </p>
        )}
      </PaginaDeConfiguracao>
    </AppShell>
  );
}
