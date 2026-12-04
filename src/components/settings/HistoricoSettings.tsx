import { useState } from "react";
import { toast } from "sonner";
import { useOrganization, useUpdateOrganization } from "@/hooks/useSetup";
import { lerHistorySettings, type HistorySettings } from "@/lib/historico";
import { Interruptor } from "./agenda/pecas";
import { s } from "./funil/estilos";

export type { HistorySettings } from "@/lib/historico";

/*
 * O que entra sozinho na linha do tempo do negócio e do contato (a leitura mora em
 * src/lib/historico.ts, que o negócio completo também usa).
 *
 * Cada chave grava na hora, como o switch de negócio automático: quem desliga
 * "mudanças pela IA" espera que a próxima já não apareça. Sem aviso de sucesso: o
 * interruptor no lugar já diz que gravou. Erro avisa, e o interruptor volta.
 */

interface Linha {
  id: string;
  titulo: string;
  descricao: string;
  valor: boolean;
  aplicar: (h: HistorySettings, v: boolean) => HistorySettings;
}

export function HistoricoSettings() {
  const { data: org } = useOrganization();
  const salvar = useUpdateOrganization();
  // O último valor gravado por esta tela vence o `org` do cache, que pode ainda
  // não ter voltado do refetch quando o próximo switch é clicado; sem isso o
  // segundo clique partiria do estado antigo e apagaria o primeiro.
  const [gravado, setGravado] = useState<HistorySettings | null>(null);
  const atual = gravado ?? lerHistorySettings((org as { history_settings?: unknown } | null)?.history_settings);

  const alternar = async (linha: Linha, valor: boolean) => {
    const proximo = linha.aplicar(atual, valor);
    try {
      setGravado(proximo);
      await salvar.mutateAsync({ history_settings: proximo as never });
    } catch (e) {
      setGravado(atual);
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  const linhas: Linha[] = [
    {
      id: "stage_changes",
      titulo: "Mudanças de etapa",
      descricao: "Toda vez que o negócio troca de etapa, entra uma linha com de onde veio, para onde foi e quem moveu.",
      valor: atual.stage_changes,
      aplicar: (h, v) => ({ ...h, stage_changes: v }),
    },
    {
      id: "status_changes",
      titulo: "Ganho, perdido e reaberto",
      descricao: "Registra quando o negócio é marcado como ganho ou perdido, e quando volta a ficar aberto.",
      valor: atual.status_changes,
      aplicar: (h, v) => ({ ...h, status_changes: v }),
    },
    {
      id: "origin_usuario",
      titulo: "Movimentos feitos pela equipe",
      descricao: "Mover o cartão em Negócios ou trocar a etapa na ficha, com o nome de quem fez.",
      valor: atual.origins.usuario,
      aplicar: (h, v) => ({ ...h, origins: { ...h.origins, usuario: v } }),
    },
    {
      id: "origin_ia",
      titulo: "Movimentos feitos pela IA",
      descricao: "Quando a IA move o negócio durante a conversa, com o motivo que ela deu.",
      valor: atual.origins.ia,
      aplicar: (h, v) => ({ ...h, origins: { ...h.origins, ia: v } }),
    },
    {
      id: "origin_automacao",
      titulo: "Movimentos feitos por automação",
      descricao: "Regras de gatilho e ação, webhooks e integrações que movem o negócio.",
      valor: atual.origins.automacao,
      aplicar: (h, v) => ({ ...h, origins: { ...h.origins, automacao: v } }),
    },
    {
      id: "ai_notes",
      titulo: "Anotações da IA",
      descricao: "Intenção de compra detectada, transferência para a equipe, sugestão de etapa e abordagem ativa viram anotações na ficha.",
      valor: atual.ai_notes,
      aplicar: (h, v) => ({ ...h, ai_notes: v }),
    },
  ];

  return (
    <div className={s.interruptores} data-testid="historico-settings">
      {linhas.map((linha) => (
        <Interruptor
          key={linha.id}
          id={`historico-${linha.id}`}
          rotulo={linha.titulo}
          dica={linha.descricao}
          ligado={linha.valor}
          desabilitado={!org || salvar.isPending}
          aoMudar={(v) => alternar(linha, v)}
          testId={`historico-${linha.id}`}
        />
      ))}
    </div>
  );
}
