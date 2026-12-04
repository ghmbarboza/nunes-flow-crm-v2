import { useEffect, useState } from "react";
import { toast } from "sonner";
import { History, Pencil, Plus, Trash2, Zap } from "lucide-react";
import {
  Aviso, Botao, CartaoTopo, CONSULTA_DO_CELULAR, Estado, EstadoVazio, Tabela, useMidia, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { LinkBiblioteca } from "@/components/library/LinkBiblioteca";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { AutomationBuilderDialog, type AutomacaoSalva } from "@/components/automations/AutomationBuilderDialog";
import { Confirmar } from "@/components/settings/Confirmar";
import { ICONE_MENU, contagem, s } from "@/components/settings/automacoes/estilos";
import {
  TRIGGERS, useAutomationLogs, useAutomations, useDeleteAutomation, useToggleAutomation,
  type Automation, type AutomationLog,
} from "@/hooks/useAutomations";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";
import { quandoComHora } from "@/lib/format";

function triggerLabel(automation: Automation): string {
  const t = automation.trigger as { type?: string } | null;
  return TRIGGERS.find((x) => x.value === t?.type)?.label ?? "Gatilho desconhecido";
}

const qtdAcoes = (a: Automation) => contagem((a.actions as unknown[] | null)?.length ?? 0, "ação", "ações");

/** O que a falha de carregar diz, sem o texto cru do banco quando ele não vem. */
const mensagemDoErro = (e: unknown) => (e instanceof Error && e.message ? e.message : "Tente de novo em alguns minutos.");

// O selo de cada execução fica como era (só "success" é sucesso): a leitura do status
// gravado pelo dispatcher é da trilha Bugs (INT-3).
const EstadoDoLog = ({ log }: { log: AutomationLog }) =>
  log.status === "success" ? <Estado tom="sucesso" rotulo="Sucesso" /> : <Estado tom="erro" rotulo="Erro" />;

function LogsSheet({ automation, onOpenChange }: { automation: Automation | null; onOpenChange: (o: boolean) => void }) {
  const { data: logs, isLoading } = useAutomationLogs(automation?.id ?? null);
  const colunas: ColunaDaTabela<AutomationLog>[] = [
    { id: "quando", titulo: "Quando", celula: (l) => quandoComHora(l.ran_at) },
    { id: "situacao", titulo: "Situação", celula: (l) => <EstadoDoLog log={l} /> },
    {
      id: "detalhe",
      titulo: "Detalhe",
      // O erro longo quebra em duas linhas; o texto inteiro fica no title.
      celula: (l) => (
        <span className={s.celulaApoio} title={l.error_msg ?? undefined}>
          {l.error_msg ?? ""}
        </span>
      ),
    },
  ];
  return (
    <Sheet open={!!automation} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {automation && (
          <>
            <SheetHeader className="text-left">
              <SheetTitle>{automation.name}</SheetTitle>
              <SheetDescription>
                {contagem(automation.run_count, "execução", "execuções")}, {automation.error_count} com erro.
              </SheetDescription>
            </SheetHeader>
            <div className="py-4">
              <Tabela<AutomationLog>
                rotulo="Execuções da automação"
                linhas={logs ?? []}
                chave={(l) => l.id}
                colunas={colunas}
                carregando={isLoading}
                vazio={
                  <EstadoVazio
                    compacto
                    nivelTitulo={3}
                    oQueFalta="Nenhuma execução ainda"
                    porQueImporta="Quando o gatilho acontecer, cada execução aparece aqui."
                    acao={null}
                  />
                }
                celular={{
                  titulo: (l) => quandoComHora(l.ran_at),
                  detalhe: (l) => l.error_msg ?? "",
                  lado: (l) => <EstadoDoLog log={l} />,
                }}
                testId="automation-logs"
              />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/**
 * Configurações > Automações > Regras: a lista das automações (gatilho, condições e ações),
 * com o construtor, o histórico de cada uma e o interruptor de ligar. A página /automations
 * antiga redireciona para cá.
 */
export default function AutomationsSettings() {
  const { data: automations, isLoading, error } = useAutomations();
  const toggle = useToggleAutomation();
  const deleteAutomation = useDeleteAutomation();
  const noCelular = useMidia(CONSULTA_DO_CELULAR);

  const [editing, setEditing] = useState<Automation | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [logsFor, setLogsFor] = useState<Automation | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Automation | null>(null);
  // A automação que acabou de ser salva: a linha dela brilha, sem aviso de sucesso.
  const [salva, setSalva] = useState<AutomacaoSalva | null>(null);

  const lista = automations ?? [];
  // A criada ainda não tem id aqui: a lista vem da mais nova para a mais velha, e a
  // primeira com o nome salvo é ela.
  const destaque = salva ? (salva.id ?? lista.find((a) => a.name === salva.nome)?.id ?? null) : null;

  useEffect(() => {
    if (!salva) return;
    const relogio = window.setTimeout(() => setSalva(null), DURACAO_DO_DESTAQUE);
    return () => window.clearTimeout(relogio);
  }, [salva]);

  const openCreate = () => { setEditing(null); setFormOpen(true); };
  const openEdit = (a: Automation) => { setEditing(a); setFormOpen(true); };

  // Sem aviso de sucesso: a linha some da lista. Na falha, a pergunta fica aberta.
  const excluir = async () => {
    if (!pendingDelete) return;
    try {
      await deleteAutomation.mutateAsync(pendingDelete.id);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Não foi possível excluir a automação. Tente de novo.");
      throw err;
    }
  };

  // O interruptor só muda quando o banco confirma; a falha avisa (INT-24), senão ele
  // voltaria ao lugar sem ninguém saber por quê.
  const alternar = (a: Automation, ligar: boolean) =>
    toggle.mutate(
      { id: a.id, is_active: ligar },
      {
        onError: () =>
          toast.error(`Não foi possível ${ligar ? "ligar" : "desligar"} a automação "${a.name}". Tente de novo.`),
      },
    );

  const interruptor = (a: Automation) => (
    <Switch
      checked={a.is_active}
      onCheckedChange={(v) => alternar(a, v)}
      aria-label={`Ativar a automação ${a.name}`}
      data-testid="automation-ativa"
    />
  );

  const colunas: ColunaDaTabela<Automation>[] = [
    {
      id: "nome",
      titulo: "Automação",
      principal: true,
      celula: (a) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{a.name}</span>
          {a.description ? <span className={s.celulaApoio}>{a.description}</span> : null}
        </span>
      ),
    },
    // A contagem das ações vai sob o gatilho: uma coluna "Ações" confundiria com a do "...".
    {
      id: "gatilho",
      titulo: "Quando roda",
      celula: (a) => (
        <span className={s.celulaDupla}>
          <span>{triggerLabel(a)}</span>
          <span className={s.celulaApoio}>{qtdAcoes(a)}</span>
        </span>
      ),
    },
    {
      id: "execucoes",
      titulo: "Execuções",
      numero: true,
      esconderAbaixoDe: 1280,
      celula: (a) => (
        <span className={s.celulaDupla}>
          <span>{a.run_count.toLocaleString("pt-BR")}</span>
          {a.error_count > 0 ? <span className={s.celulaApoio}>{a.error_count} com erro</span> : null}
        </span>
      ),
    },
    { id: "ativa", titulo: "Ativa", interativa: true, celula: interruptor },
  ];

  return (
    <section className={s.secaoDeLista} aria-labelledby="automacoes-regras-titulo" data-testid="automations-regras">
      <CartaoTopo
        id="automacoes-regras-titulo"
        titulo="Regras de gatilho e ação"
        apoio="Quando algo acontece no CRM, a plataforma faz o que você definir."
        acao={
          <Botao tamanho="compacto" icone={<Plus size={18} strokeWidth={1.75} />} onClick={openCreate} data-testid="automation-new">
            Nova automação
          </Botao>
        }
      />

      {error ? (
        // O testid de erro é o que os e2e procuram para dizer que a tela quebrou.
        <div data-testid="error-state">
          <Aviso tom="erro" titulo="Não foi possível carregar as automações">{mensagemDoErro(error)}</Aviso>
        </div>
      ) : (
        <Tabela<Automation>
          rotulo="Automações"
          linhas={lista}
          chave={(a) => a.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          // No celular o interruptor mora no lado do item, e botão dentro de botão não
          // vale: editar fica no "...".
          aoAbrir={noCelular ? undefined : openEdit}
          vazio={
            <EstadoVazio
              forma="tabela"
              nivelTitulo={3}
              icone={<Zap size={20} strokeWidth={1.5} />}
              oQueFalta="Nenhuma automação ainda"
              porQueImporta="Crie a primeira em Nova automação ou use um modelo pronto da Biblioteca."
              acao={<LinkBiblioteca categoria="automation" />}
            />
          }
          acoes={(a) => (
            <MenuDaLinha rotulo={`Ações para ${a.name}`} testId="automation-acoes">
              <DropdownMenuItem onSelect={() => openEdit(a)} data-testid="automation-editar">
                <Pencil className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Editar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setLogsFor(a)} data-testid="automation-historico">
                <History className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Ver histórico
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPendingDelete(a)} data-testid="automation-excluir">
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Excluir
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{
            titulo: (a) => a.name,
            detalhe: (a) => `${triggerLabel(a)} · ${qtdAcoes(a)}`,
            lado: interruptor,
          }}
          atributosDaLinha={(a) => ({ "data-testid": "automation-row", "data-nome": a.name })}
        />
      )}

      <AutomationBuilderDialog open={formOpen} onOpenChange={setFormOpen} automation={editing} aoSalvar={setSalva} />
      <LogsSheet automation={logsFor} onOpenChange={(o) => !o && setLogsFor(null)} />

      <Confirmar
        aberto={!!pendingDelete}
        titulo="Excluir esta automação?"
        descricao={
          pendingDelete
            ? `"${pendingDelete.name}" para de rodar, e o histórico de execuções dela é apagado.`
            : null
        }
        acao="Excluir automação"
        aoConfirmar={excluir}
        aoFechar={() => setPendingDelete(null)}
        testId="automation-excluir-confirmar"
      />
    </section>
  );
}
