import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Download, History, Undo2 } from "lucide-react";
import {
  CartaoTopo, Estado, EstadoVazio, Segmentado, Tabela, type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Confirmar } from "@/components/settings/Confirmar";
import CrmConnectPanel from "@/components/settings/CrmConnectPanel";
import ImportHistorySettings from "@/components/settings/ImportHistorySettings";
import { s } from "@/components/settings/importacao/estilos";
import { EFEITO_DESFAZER, PERGUNTA_DESFAZER } from "@/components/settings/importacao/textos";
import { ImportadorPlanilha } from "@/components/importacao/ImportadorPlanilha";
import { ErroAoCarregar } from "@/components/importacao/pecas";
import { plural } from "@/components/importacao/textos";
import { useComecarImportacao } from "@/components/importacao/useComecarImportacao";
import { downloadCsv } from "@/lib/csv";
import { dataCurta, quandoComHora } from "@/lib/format";
import { useAuth } from "@/hooks/useAuth";
import { useImports, useUndoImport } from "@/hooks/useImportacao";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import { IMPORT_KIND_LABELS, IMPORT_SOURCE_LABELS, type ImportKind, type ImportSource } from "@/lib/importacao";
import { situacaoDaImportacao, textoDaBarra } from "@/lib/importacaoResumo";
import type { SituacaoDaImportacao } from "@/lib/importacaoTipos";

const SITUACAO: Record<SituacaoDaImportacao, { rotulo: string; tom: TomEstado }> = {
  andamento: { rotulo: "Em andamento", tom: "andamento" },
  concluida: { rotulo: "Concluída", tom: "sucesso" },
  falhou: { rotulo: "Falhou", tom: "erro" },
  desfeita: { rotulo: "Desfeita", tom: "neutro" },
  parou: { rotulo: "Parou no meio", tom: "atencao" },
};

// "conversas": o histórico de outro atendimento, que morava em Integrações (decisão 3 da
// spec do acabamento); o link antigo `?integration=import-history` leva para cá.
const SECOES = ["arquivo", "crm", "conversas", "historico"] as const;
type Secao = (typeof SECOES)[number];

// Os valores do endereço ficam os de hoje (links da ajuda e de Integrações); só os nomes mudam.
const OPCOES: readonly { valor: Secao; rotulo: string; testId: string }[] = [
  { valor: "arquivo", rotulo: "Planilha", testId: "import-section" },
  { valor: "crm", rotulo: "Outro CRM", testId: "import-section" },
  { valor: "conversas", rotulo: "Conversas", testId: "import-section" },
  { valor: "historico", rotulo: "Histórico", testId: "import-section" },
];

type Importacao = NonNullable<ReturnType<typeof useImports>["data"]>[number];
type Stats = { total?: number; created?: number; updated?: number; error?: number };

/**
 * Configurações > Importação, em quatro opções: Planilha (assistente em passos),
 * Outro CRM (HubSpot, Pipedrive, RD Station, Agendor, Kommo, Salesforce), Conversas (o
 * histórico de outro atendimento, que veio de Integrações) e Histórico (desfazer e
 * relatório de erros). As duas primeiras entregam o plano ao motor desta aba, que segue
 * enquanto a aba estiver aberta.
 */
export default function ImportSettings() {
  const [params, setParams] = useSearchParams();
  const secaoParam = params.get("secao");
  const secao: Secao = (SECOES as readonly string[]).includes(secaoParam ?? "") ? (secaoParam as Secao) : "arquivo";
  const trocar = (valor: Secao) => {
    const proximos = new URLSearchParams(params);
    proximos.set("secao", valor);
    setParams(proximos, { replace: true });
  };
  const { estado, temDemo, comecar } = useComecarImportacao();
  const andamento = estado.fase === "rodando" ? textoDaBarra(estado) : null;

  return (
    <div className={s.secoes} data-testid="import-settings">
      {andamento && (
        <div data-testid="import-andamento">
          <Estado tom="andamento" rotulo={andamento} />
        </div>
      )}
      <Segmentado<Secao> rotulo="Parte da importação" opcoes={OPCOES} valor={secao} aoMudar={trocar} className={s.seletor} />

      {secao === "crm" && <CrmConnectPanel />}

      {secao === "conversas" && <ImportHistorySettings />}

      {/* Sempre montada (escondida quando inativa): trocar de opção no meio não perde o passo nem o resultado. */}
      <div className={s.parte} hidden={secao !== "arquivo"}>
        <ImportadorPlanilha modo="configuracoes" estado={estado} avisoDemo={temDemo} onConfirmar={comecar} />
      </div>

      {secao === "historico" && <HistoricoDasImportacoes />}
    </div>
  );
}

/** "Contatos" e a conta: "2 linhas: 2 criados, 0 atualizados, 0 erros". */
function oQueEntrou(imp: Importacao): { tipo: string; conta: string } {
  const stats = (imp.stats ?? {}) as Stats;
  return {
    tipo: IMPORT_KIND_LABELS[imp.kind as ImportKind] ?? imp.kind,
    conta: `${plural(stats.total ?? 0, "linha")}: ${plural(stats.created ?? 0, "criado")}, ${plural(stats.updated ?? 0, "atualizado")}, ${plural(stats.error ?? 0, "erro")}`,
  };
}

/**
 * A origem ("HubSpot") e o arquivo, ou "Sincronização" quando veio de um CRM conectado.
 * Sem arquivo nem conexão, só a origem.
 */
function deOnde(imp: Importacao): { origem: string; arquivo: string | null } {
  return {
    origem: IMPORT_SOURCE_LABELS[imp.source as ImportSource] ?? imp.source,
    arquivo: imp.connection_id ? "Sincronização" : imp.file_name ?? null,
  };
}

/**
 * As importações feitas, na Tabela do kit: o que entrou, de onde, quando e a situação.
 * Na concluída, o menu da linha baixa os erros (o CSV de hoje) e desfaz, com a pergunta
 * antes: desfazer apaga o que a importação trouxe, e não tem volta.
 */
function HistoricoDasImportacoes() {
  const { data: importacoes, isLoading, error, refetch } = useImports();
  const desfazer = useUndoImport();
  const { user } = useAuth();
  // Só o motor: o histórico não começa importação nenhuma.
  const { estado, rodandoAqui, limpar } = useImportacaoEmSegundoPlano();
  const rodando = estado.fase === "rodando";
  const [desfazendo, setDesfazendo] = useState<Importacao | null>(null);

  // Fica o aviso: ele diz quantos registros saíram, e a tela só mostra "Desfeita".
  const desfazerImportacao = async () => {
    if (!desfazendo) return;
    const id = desfazendo.id;
    try {
      const r = await desfazer.mutateAsync(id);
      // Desfeita a importação que o motor desta aba guarda como resultado: o
      // primeiro passo, a barra e o preparo deixam de dizer que ela entrou.
      if ((estado.fase === "concluida" || estado.fase === "falhou") && estado.resumo.porTipo.some((t) => t.importId === id)) limpar();
      toast.success(`Desfeito: ${r.contacts ?? 0} contatos, ${r.companies ?? 0} empresas, ${r.deals ?? 0} negócios, ${r.activities ?? 0} atividades apagados.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível desfazer.");
      // A pergunta fica aberta para tentar de novo.
      throw e;
    }
  };

  // Só a lista que não veio é erro: com ela na tela, uma releitura que falha não a tira.
  if (error && !importacoes) {
    return <ErroAoCarregar titulo="Não foi possível carregar as importações" erro={error} aoTentar={() => void refetch()} />;
  }

  const ctxSituacao = { rodandoAqui, euId: user?.id ?? null, agora: Date.now() };
  const situacaoDe = (imp: Importacao) => situacaoDaImportacao(imp, ctxSituacao);

  const colunas: ColunaDaTabela<Importacao>[] = [
    {
      id: "o-que",
      titulo: "O que entrou",
      celula: (imp) => {
        const { tipo, conta } = oQueEntrou(imp);
        return (
          <span className={s.celula}>
            <span className={s.principal}>{tipo}</span>
            <span className={s.detalhe}>{conta}</span>
          </span>
        );
      },
    },
    {
      id: "origem",
      titulo: "De onde",
      celula: (imp) => {
        const { origem, arquivo } = deOnde(imp);
        return (
          <span className={s.celula}>
            <span>{origem}</span>
            {arquivo ? <span className={s.detalhe}>{arquivo}</span> : null}
          </span>
        );
      },
    },
    // O dia e a hora de Brasília; hoje, só a hora.
    { id: "quando", titulo: "Quando", celula: (imp) => quandoComHora(imp.created_at) },
    {
      id: "situacao",
      titulo: "Situação",
      celula: (imp) => {
        const { rotulo, tom } = SITUACAO[situacaoDe(imp)];
        return <Estado tom={tom} rotulo={rotulo} />;
      },
    },
  ];

  // Só a concluída tem o que fazer: erros para baixar e o desfazer.
  const acoes = (imp: Importacao) => {
    if (situacaoDe(imp) !== "concluida") return null;
    const { tipo } = oQueEntrou(imp);
    const { origem, arquivo } = deOnde(imp);
    return (
      // Sem arquivo nem conexão, o menu se chama pela origem ("…, HubSpot"), e não "…, null".
      <MenuDaLinha rotulo={`Ações da importação de ${tipo.toLowerCase()}, ${arquivo ?? origem}`} testId="import-acoes">
        {imp.error_report && (
          <DropdownMenuItem
            onSelect={() => downloadCsv(`erros-${imp.file_name ?? "importacao"}.csv`, imp.error_report!)}
            data-testid="import-erros"
          >
            <Download className="mr-2 h-4 w-4" strokeWidth={1.5} />
            Baixar os erros
          </DropdownMenuItem>
        )}
        {/* Desligado enquanto o motor roda: desfazer invalida `imports` no meio da rodada. */}
        <DropdownMenuItem
          onSelect={() => setDesfazendo(imp)}
          disabled={desfazer.isPending || rodando}
          data-testid="import-undo"
        >
          <Undo2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
          Desfazer
        </DropdownMenuItem>
      </MenuDaLinha>
    );
  };

  return (
    <section className={s.secoes} aria-labelledby="import-historico-titulo" data-testid="import-history">
      <CartaoTopo
        nivel={2}
        id="import-historico-titulo"
        titulo="Importações feitas"
        apoio="No menu de cada importação concluída, baixe os erros ou desfaça o que ela trouxe."
      />
      <Tabela<Importacao>
        rotulo="Importações feitas"
        linhas={importacoes ?? []}
        chave={(imp) => imp.id}
        colunas={colunas}
        carregando={isLoading}
        acoes={acoes}
        celular={{
          titulo: (imp) => `${oQueEntrou(imp).tipo} · ${deOnde(imp).origem}`,
          // No celular a linha é uma só: a situação e o dia curto (de Brasília) vêm antes do
          // arquivo, que é o que pode cortar.
          detalhe: (imp) =>
            [SITUACAO[situacaoDe(imp)].rotulo, dataCurta(imp.created_at), deOnde(imp).arquivo].filter(Boolean).join(" · "),
        }}
        atributosDaLinha={(imp) => ({ "data-testid": `import-${imp.id}` })}
        apagada={(imp) => situacaoDe(imp) === "desfeita"}
        vazio={
          <EstadoVazio
            forma="tabela"
            nivelTitulo={3}
            icone={<History size={20} strokeWidth={1.5} />}
            oQueFalta="Nenhuma importação ainda"
            porQueImporta="Cada planilha ou sincronização aparece aqui, com o que entrou e o desfazer."
            acao={null}
          />
        }
      />
      <Confirmar
        aberto={!!desfazendo}
        titulo={PERGUNTA_DESFAZER}
        descricao={EFEITO_DESFAZER}
        acao="Desfazer importação"
        carregando={desfazer.isPending}
        aoConfirmar={desfazerImportacao}
        aoFechar={() => setDesfazendo(null)}
        testId="import-desfazer-confirmar"
      />
    </section>
  );
}
