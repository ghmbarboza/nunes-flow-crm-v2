import { Lock } from "lucide-react";
import { EstadoVazio } from "@/components/via";
import { AgentLoadPanel } from "@/components/team/AgentLoadPanel";
import TeamSettings from "@/components/settings/TeamSettings";
import { useAuth } from "@/hooks/useAuth";

/**
 * Configurações › Usuários: a equipe (aprovação, papéis e canais) e o
 * atendimento agora (a antiga página /team). O acesso é o mesmo de antes, por
 * seção:
 *
 *  - Equipe (TeamSettings): só administrador;
 *  - Atendimento agora: administrador, diretor ou gerente (como era em /team);
 *  - quem não supervisiona vê o aviso de acesso restrito, como via em /team.
 *
 * A equipe vem primeiro: é o que o administrador abre Usuários para fazer.
 */
export default function EquipeSettings() {
  const { isAdmin, profile } = useAuth();
  const canSupervise = isAdmin || profile?.crm_role === "gerente" || profile?.crm_role === "diretor";

  if (!canSupervise && !isAdmin) {
    return (
      <EstadoVazio
        icone={<Lock size={24} strokeWidth={1.5} />}
        oQueFalta="Acesso restrito"
        porQueImporta="O painel da equipe é para administradores, diretores e gerentes."
        acao={null}
      />
    );
  }

  return (
    <>
      {isAdmin && <TeamSettings />}
      {canSupervise && <AgentLoadPanel />}
    </>
  );
}
