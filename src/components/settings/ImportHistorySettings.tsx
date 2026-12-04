import { useState } from "react";
import { MessagesSquare, Upload } from "lucide-react";
import { Botao, CartaoTopo, Estado, EstadoVazio, Tabela, type ColunaDaTabela, type TomEstado } from "@/components/via";
import { ImportHistoryDialog } from "@/components/settings/ImportHistoryDialog";
import { s } from "@/components/settings/importacao/estilos";
import { ORIGENS_DAS_CONVERSAS, ROTULO_IMPORTAR_CONVERSAS, TEXTO_CONVERSAS } from "@/components/settings/importacao/textos";
import { ErroAoCarregar } from "@/components/importacao/pecas";
import { mensagens, plural } from "@/components/importacao/textos";
import { useConversationImports, type ConversationImport } from "@/hooks/useConversationImport";
import { dataCurta, quandoComHora } from "@/lib/format";

const SITUACAO: Record<string, { rotulo: string; tom: TomEstado }> = {
  pending: { rotulo: "Na fila", tom: "neutro" },
  processing: { rotulo: "Importando", tom: "andamento" },
  completed: { rotulo: "Concluída", tom: "sucesso" },
  failed: { rotulo: "Falhou", tom: "erro" },
};

const situacaoDe = (imp: ConversationImport) => SITUACAO[imp.status] ?? { rotulo: imp.status, tom: "neutro" as TomEstado };
const origemDe = (imp: ConversationImport) =>
  ORIGENS_DAS_CONVERSAS.find((o) => o.value === imp.source_platform)?.curto ?? imp.source_platform;
// Só a concluída tem as contas certas: a que falhou para no meio.
const contaDe = (imp: ConversationImport) =>
  imp.status === "completed" ? `${plural(imp.total_conversations ?? 0, "conversa")}, ${mensagens(imp.total_messages ?? 0)}` : "";

/**
 * Configurações › Importação › Conversas: o histórico de outra ferramenta de
 * atendimento (Chatwoot, Zendesk, Intercom ou CSV). Veio de Integrações (decisão 3
 * da spec do acabamento), com o mesmo assistente e os mesmos hooks.
 */
export default function ImportHistorySettings() {
  const { data: imports, isLoading, error, refetch } = useConversationImports();
  const [open, setOpen] = useState(false);

  const colunas: ColunaDaTabela<ConversationImport>[] = [
    {
      id: "arquivo",
      titulo: "Arquivo",
      // A origem aparece uma vez: sem arquivo, ela é o nome da linha; com arquivo, vem embaixo dele.
      celula: (imp) => (
        <span className={s.celula}>
          <span className={s.principal}>{imp.file_name ?? origemDe(imp)}</span>
          {imp.file_name ? <span className={s.detalhe}>{origemDe(imp)}</span> : null}
        </span>
      ),
    },
    {
      id: "situacao",
      titulo: "Situação",
      celula: (imp) => (
        <span className={s.celula}>
          <Estado {...situacaoDe(imp)} />
          {imp.error_msg ? <span className={s.detalhe}>{imp.error_msg}</span> : null}
        </span>
      ),
    },
    { id: "conta", titulo: "O que entrou", celula: contaDe },
    // O dia e a hora de Brasília; hoje, só a hora.
    { id: "quando", titulo: "Quando", celula: (imp) => quandoComHora(imp.started_at) },
  ];

  return (
    <section className={s.secoes} aria-labelledby="import-conversas-titulo" data-testid="import-conversas">
      <CartaoTopo
        nivel={2}
        id="import-conversas-titulo"
        titulo="Conversas de outro atendimento"
        apoio={TEXTO_CONVERSAS}
        acao={
          <Botao tamanho="compacto" icone={<Upload size={18} strokeWidth={1.5} />} onClick={() => setOpen(true)} data-testid="import-history-abrir">
            {ROTULO_IMPORTAR_CONVERSAS}
          </Botao>
        }
      />
      {error && !imports ? (
        // A lista que não veio é erro, não "Nenhuma conversa importada ainda". Importar segue valendo.
        <ErroAoCarregar titulo="Não foi possível carregar as conversas importadas" erro={error} aoTentar={() => void refetch()} />
      ) : (
        <Tabela<ConversationImport>
          rotulo="Conversas importadas"
          linhas={imports ?? []}
          chave={(imp) => imp.id}
          colunas={colunas}
          carregando={isLoading}
          celular={{
            // A origem é o nome (uma vez só, com arquivo ou sem). A situação, a conta e o dia
            // curto ficam numa linha; o arquivo, numa linha própria, para não ser o que corta.
            titulo: origemDe,
            detalhe: (imp) => (
              <>
                <span className={s.detalheLinha}>
                  {[situacaoDe(imp).rotulo, contaDe(imp), imp.error_msg, imp.started_at ? dataCurta(imp.started_at) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {imp.file_name ? <span className={s.detalheArquivo}>{imp.file_name}</span> : null}
              </>
            ),
          }}
          atributosDaLinha={() => ({ "data-testid": "import-history-linha" })}
          vazio={
            <EstadoVazio
              compacto
              nivelTitulo={3}
              icone={<MessagesSquare size={20} strokeWidth={1.5} />}
              oQueFalta="Nenhuma conversa importada ainda"
              porQueImporta="Com o histórico aqui, quem atende vê o que o cliente já falou antes."
              acao={null}
            />
          }
        />
      )}
      <ImportHistoryDialog open={open} onOpenChange={setOpen} />
    </section>
  );
}
