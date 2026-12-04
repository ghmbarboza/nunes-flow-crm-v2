import { useEffect, useId, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronDown } from "lucide-react";
import { Estado, Selo, type TomEstado } from "@/components/via";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { s } from "@/components/settings/integracoes/estilos";

/** Estado de status exibido no cabeçalho: sempre o real, nunca otimista. */
export type StatusIntegracao = "ok" | "pendente" | "ausente";

/** Se a integração é essencial, recomendada ou opcional para quem está começando. */
export type Recomendacao = "essencial" | "recomendado" | "opcional";

const RECOMENDACAO_LABEL: Record<Recomendacao, string> = {
  essencial: "Essencial",
  recomendado: "Recomendado",
  opcional: "Opcional",
};

// O estado se lê pelo texto e pelo ícone (Estado do kit); a cor só reforça.
const TOM_DO_STATUS: Record<StatusIntegracao, TomEstado> = {
  ok: "sucesso",
  pendente: "atencao",
  ausente: "neutro",
};

/**
 * Card colapsável de Configurações > Integrações.
 *
 * A aba era uma pilha de formulários abertos: para saber o que estava ligado o
 * usuário rolava tudo. Fechado, cada integração ocupa uma linha escaneável
 * (ícone + nome + propósito + relevância + status); expandida, mostra a
 * configuração completa. `abrirPorPadrao` existe só para navegação direcionada
 * (link com ?integration=...). A relevância é um `Selo` (um fato do item) e o
 * status é um `Estado` (texto e ícone), como no resto do kit.
 */
export function IntegrationCard({
  icon: Icon,
  title,
  purpose,
  recomendacao,
  status,
  statusLabel,
  headerAction,
  abrirPorPadrao = false,
  inteira = false,
  testId,
  children,
}: {
  icon: LucideIcon;
  title: string;
  purpose: string;
  recomendacao: Recomendacao;
  status: StatusIntegracao;
  statusLabel: string;
  /** Controle que precisa ficar acessível com o card fechado (ex.: switch do ERP). */
  headerAction?: ReactNode;
  abrirPorPadrao?: boolean;
  /** Ocupa a largura toda da grade (a partir de 1024 px): o corpo tem tabelas (ERP e Webhooks),
      ou o cartão fica entre dois inteiros (Salesforce), sem buraco de meia coluna ao lado. */
  inteira?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const [aberto, setAberto] = useState(abrirPorPadrao);
  const id = useId();

  // Navegação direcionada pode chegar depois da primeira renderização (o param
  // é lido no pai), então o card acompanha quando ela aponta para ele.
  useEffect(() => {
    if (abrirPorPadrao) setAberto(true);
  }, [abrirPorPadrao]);

  return (
    <Collapsible
      open={aberto}
      onOpenChange={setAberto}
      // Sem o respiro do via-card: o cabeçalho e o corpo têm o deles, e os dois somados
      // deixavam o cartão fechado alto, com o conteúdo boiando no meio.
      className={inteira ? `via-card p-0 ${s.inteira}` : "via-card p-0"}
      data-testid={testId}
      data-inteira={inteira || undefined}
    >
      <div className="flex items-center gap-3 p-4">
        {/* O gatilho dentro de um h2 (o padrão do acordeão): entre o h1 da página e os h3
            das seções de dentro, a página não pula nível. */}
        <h2 className={`flex min-w-0 flex-1 ${s.cabecalho}`} data-testid={testId ? `${testId}-titulo` : undefined}>
        {/* -m-2 p-2: o fundo do hover ganha respiro sem mudar o lugar de nada. Abaixo de sm,
            uma grade: o ícone, o nome e a seta na 1ª linha, e os selos na 2ª, de ponta a ponta. */}
        <CollapsibleTrigger
          className="-m-2 grid w-full min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-[10px] p-2 text-left transition-colors hover:bg-[var(--via-canvas)] focus-visible:outline-none focus-visible:[box-shadow:var(--via-anel)] motion-reduce:transition-none sm:flex sm:gap-3"
          // O nome do título (e do botão) é só o nome da integração; o propósito e os selos
          // são a descrição, lida depois.
          aria-labelledby={`${id}-nome`}
          aria-describedby={`${id}-apoio ${id}-selos`}
          data-testid={testId ? `${testId}-toggle` : undefined}
        >
          <Icon
            className="h-5 w-5 shrink-0"
            strokeWidth={1.5}
            aria-hidden
            style={{ color: "var(--via-tinta-2)" }}
          />
          {/* Em duas colunas (1280) não cabe nome e selos lado a lado: o nome nunca
              encolhe abaixo de 14rem e os selos descem para a linha de baixo. Abaixo de sm,
              este grupo some da caixa (contents) e o nome e os selos entram na grade. */}
          <span className="contents sm:flex sm:min-w-0 sm:flex-1 sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2">
            <span
              className="min-w-[min(100%,14rem)] flex-[1_1_14rem]"
              data-testid={testId ? `${testId}-nome` : undefined}
            >
              <span
                id={`${id}-nome`}
                className="block truncate text-sm font-medium"
                style={{ color: "var(--via-tinta)" }}
              >
                {title}
              </span>
              <span id={`${id}-apoio`} className="block truncate text-xs" style={{ color: "var(--via-tinta-2)" }}>
                {purpose}
              </span>
            </span>
            {/* Abaixo de sm, os selos na 2ª linha da grade, da borda do ícone até a da seta:
                na coluna do nome, estreita, o grupo quebrava um selo por linha. */}
            <span
              id={`${id}-selos`}
              className="col-span-full row-start-2 flex flex-wrap items-center gap-x-3 gap-y-2"
              data-testid={testId ? `${testId}-selos` : undefined}
            >
              {recomendacao === "essencial" ? (
                <Selo tom="ciano" compacto>{RECOMENDACAO_LABEL[recomendacao]}</Selo>
              ) : (
                <Selo variante="fato" compacto>{RECOMENDACAO_LABEL[recomendacao]}</Selo>
              )}
              <span
                className="inline-flex"
                data-testid={status === "pendente" ? "status-pendente" : undefined}
                data-status={status}
              >
                <Estado tom={TOM_DO_STATUS[status]} rotulo={statusLabel} tamanho="meta" />
              </span>
            </span>
          </span>
          <ChevronDown
            className={`col-start-3 row-start-1 h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${aberto ? "rotate-180" : ""}`}
            strokeWidth={1.5}
            aria-hidden
          />
        </CollapsibleTrigger>
        </h2>
        {headerAction}
      </div>
      <CollapsibleContent>
        <div className="border-t px-4 py-4 sm:px-5 sm:py-5" style={{ borderColor: "var(--via-linha)" }}>
          {children}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
