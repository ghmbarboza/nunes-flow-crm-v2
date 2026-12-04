import { useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Plus, UserRound } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  Aviso, Botao, CabecalhoDaTela, EstadoVazio, Esqueleto, Pagina, type Classes,
} from "@/components/via";
import { FILTRO, ICONE_DO_FILTRO } from "@/components/listas/filtros";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Confirmar } from "@/components/settings/Confirmar";
import { CartaoDaMeta } from "@/components/metas/CartaoDaMeta";
import { MetaFormDialog } from "@/components/metas/MetaFormDialog";
import { SeletorPeriodo } from "@/components/metas/SeletorPeriodo";
import { TODOS_OS_RESPONSAVEIS, metaAparece, tituloDaMeta } from "@/components/metas/filtroDaTela";
import {
  ASSIGN_INDIVIDUAL, ASSIGN_TEAM, useDeleteSalesGoal, useSalesGoals, type MetaComProgresso,
} from "@/hooks/useSalesGoals";
import { useOrgMemberNames, useOrgMembers } from "@/hooks/useOrgMembers";
import { usePipelines } from "@/hooks/usePipelines";
import { periodoQueContem, type Periodo } from "@/lib/metas";
import { diaDeBrasilia } from "@/lib/painel";
import estilos from "@/components/metas/Metas.module.css";

const s = estilos as Classes<"grade">;
const ICONE = { size: 18, strokeWidth: 1.75 } as const;

function plural(n: number, um: string, varios: string) {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
}

/**
 * Metas: cada uma com período próprio (semana, mês, trimestre, semestre, ano ou
 * datas livres), responsável, filtros e alvo. A tela mostra as metas que têm
 * algum dia dentro do período escolhido no topo.
 */
export default function SalesGoalsPage() {
  const hoje = diaDeBrasilia(new Date());
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoQueContem("mes", diaDeBrasilia(new Date())));
  const [filtroResponsavel, setFiltroResponsavel] = useState(TODOS_OS_RESPONSAVEIS);
  const [formulario, setFormulario] = useState<MetaComProgresso | "nova" | null>(null);
  const [excluindo, setExcluindo] = useState<MetaComProgresso | null>(null);

  const { data: metas, isLoading, error, refetch } = useSalesGoals(periodo);
  const { data: membros } = useOrgMembers();
  const nomes = useOrgMemberNames();
  const { data: funis } = usePipelines();
  const excluir = useDeleteSalesGoal();

  const visiveis = (metas ?? []).filter((m) => metaAparece(m, periodo, filtroResponsavel));
  const batidas = visiveis.filter((m) => m.progresso.atingiu).length;
  const resumo =
    visiveis.length === 0
      ? undefined
      : batidas > 0
        ? `${plural(visiveis.length, "meta", "metas")} · ${plural(batidas, "batida", "batidas")}`
        : plural(visiveis.length, "meta", "metas");

  const confirmarExclusao = async () => {
    if (!excluindo) return;
    try {
      await excluir.mutateAsync(excluindo.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir a meta.");
      // Relança: a confirmação fica aberta para tentar de novo.
      throw e;
    }
  };

  const novaMeta = () => setFormulario("nova");

  const conteudo =
    error && !metas ? (
      <div data-testid="error-state">
        <Aviso
          tom="erro"
          titulo="Não foi possível carregar as metas"
          acao={<Botao variante="contorno" tamanho="compacto" onClick={() => void refetch()}>Tentar de novo</Botao>}
        >
          {error instanceof Error && error.message ? error.message : "Tente de novo em alguns minutos."}
        </Aviso>
      </div>
    ) : isLoading ? (
      <div className={s.grade} aria-busy="true">
        <Esqueleto forma="bloco" altura={184} raio="card" rotulo="Carregando as metas" />
        <Esqueleto forma="bloco" altura={184} raio="card" />
      </div>
    ) : (metas ?? []).length === 0 ? (
      <EstadoVazio
        forma="cartao"
        oQueFalta="Nenhuma meta neste período"
        porQueImporta="Crie metas de receita, negócios, leads ou atividades, para uma pessoa ou para o time."
        acao={<Botao tamanho="compacto" icone={<Plus {...ICONE} />} onClick={novaMeta}>Criar meta</Botao>}
      />
    ) : visiveis.length === 0 ? (
      <EstadoVazio
        forma="cartao"
        oQueFalta="Nenhuma meta neste período"
        porQueImporta="Há metas de outros responsáveis neste período."
        acao={null}
        filtrado={{
          texto: "Nenhuma meta deste responsável no período.",
          aoLimpar: (
            <Botao variante="contorno" tamanho="compacto" onClick={() => setFiltroResponsavel(TODOS_OS_RESPONSAVEIS)}>
              Ver todos os responsáveis
            </Botao>
          ),
        }}
      />
    ) : (
      <ul className={s.grade} aria-label="Metas">
        {visiveis.map((meta) => (
          <CartaoDaMeta
            key={meta.id}
            meta={meta}
            responsavel={meta.assign_type === ASSIGN_INDIVIDUAL ? nomes.get(meta.user_id ?? "") ?? "Usuário" : "Time inteiro"}
            nomeDoFunil={(id) => funis?.find((f) => f.id === id)?.name}
            funisCarregados={funis !== undefined}
            hoje={hoje}
            aoEditar={() => setFormulario(meta)}
            aoExcluir={() => setExcluindo(meta)}
          />
        ))}
      </ul>
    );

  return (
    <AppShell>
      <Pagina>
        <CabecalhoDaTela
          titulo="Metas"
          resumo={resumo}
          acoes={
            <Botao icone={<Plus {...ICONE} />} onClick={novaMeta} data-testid="meta-nova">
              Nova meta
            </Botao>
          }
        >
          <div className="flex w-full min-w-0 flex-wrap items-center gap-3">
            <SeletorPeriodo modo="tela" valor={periodo} onChange={setPeriodo} testIdPrefix="metas-periodo" />
            {/* aria-label porque o combobox do Radix não tira nome do valor (axe: button-name). */}
            <Select value={filtroResponsavel} onValueChange={setFiltroResponsavel}>
              <SelectTrigger className={FILTRO} aria-label="Filtrar por responsável" data-testid="metas-responsavel">
                <UserRound className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS_OS_RESPONSAVEIS}>Todos os responsáveis</SelectItem>
                <SelectItem value={ASSIGN_TEAM}>Metas do time</SelectItem>
                {(membros ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CabecalhoDaTela>

        <div data-entrada style={{ "--via-ordem": 2 } as CSSProperties}>
          {conteudo}
        </div>
      </Pagina>

      {formulario && (
        <MetaFormDialog
          meta={formulario === "nova" ? null : formulario}
          periodoDaTela={periodo}
          responsavelDaTela={filtroResponsavel}
          onClose={() => setFormulario(null)}
        />
      )}

      <Confirmar
        aberto={!!excluindo}
        titulo={excluindo ? `Excluir a meta "${tituloDaMeta(excluindo)}"?` : ""}
        descricao="A meta sai da lista. Os negócios, contatos e atividades usados na conta continuam como estão."
        acao="Excluir meta"
        aoConfirmar={confirmarExclusao}
        aoFechar={() => setExcluindo(null)}
        testId="meta-excluir-confirmar"
      />
    </AppShell>
  );
}
