import { useEffect, useState } from "react";
import { toast } from "sonner";
import { GitBranch, ListOrdered, Plus, Trash2 } from "lucide-react";
import {
  Aviso, Botao, Campo, CartaoTopo, CONSULTA_DO_CELULAR, EstadoVazio, Tabela, useMidia, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { LinkBiblioteca } from "@/components/library/LinkBiblioteca";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { SequenceSheet } from "@/components/email/SequenceSheet";
import { Confirmar } from "@/components/settings/Confirmar";
import { ICONE_MENU, contagem, s } from "@/components/settings/automacoes/estilos";
import {
  useDeleteSequence, useEmailSequences, useSaveSequence, type SequenceWithCounts,
} from "@/hooks/useEmailSequences";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";

/**
 * Configurações > Automações > Cadências > Sequências de e-mail: a lista, criar, ligar e
 * excluir. As etapas de cada uma abrem na gaveta (`SequenceSheet`). A página
 * /email-sequences antiga redireciona para cá.
 */
export default function SequencesSettings() {
  const { data: sequences, isLoading, error } = useEmailSequences();
  const saveSequence = useSaveSequence();
  const deleteSequence = useDeleteSequence();
  const noCelular = useMidia(CONSULTA_DO_CELULAR);

  const [selected, setSelected] = useState<SequenceWithCounts | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [erroDoNome, setErroDoNome] = useState<string | undefined>();
  const [pendingDelete, setPendingDelete] = useState<SequenceWithCounts | null>(null);
  // A sequência que acabou de nascer: a linha brilha, sem aviso de sucesso.
  const [destaque, setDestaque] = useState<string | null>(null);

  useEffect(() => {
    if (!destaque) return;
    const relogio = window.setTimeout(() => setDestaque(null), DURACAO_DO_DESTAQUE);
    return () => window.clearTimeout(relogio);
  }, [destaque]);

  const abrirCriacao = () => {
    setNewName("");
    setErroDoNome(undefined);
    setCreateOpen(true);
  };

  const create = async () => {
    if (!newName.trim()) {
      setErroDoNome("Informe o nome da sequência.");
      return;
    }
    try {
      const id = await saveSequence.mutateAsync({ name: newName.trim() });
      setDestaque(id);
      setNewName("");
      setCreateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível criar.");
    }
  };

  // Sem aviso de sucesso: a linha some. Na falha, a pergunta fica aberta.
  const excluir = async () => {
    if (!pendingDelete) return;
    try {
      await deleteSequence.mutateAsync(pendingDelete.id);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Não foi possível excluir a sequência. Tente de novo.");
      throw err;
    }
  };

  // Grava na hora, como antes; a falha avisa (senão o interruptor volta sem explicação).
  const alternar = (seq: SequenceWithCounts, ligar: boolean) =>
    saveSequence.mutate(
      { id: seq.id, name: seq.name, is_active: ligar },
      {
        onError: () =>
          toast.error(`Não foi possível ${ligar ? "ligar" : "desligar"} a sequência "${seq.name}". Tente de novo.`),
      },
    );

  const interruptor = (seq: SequenceWithCounts) => (
    <Switch
      checked={seq.is_active}
      onCheckedChange={(v) => alternar(seq, v)}
      aria-label={`Ativar a sequência ${seq.name}`}
      data-testid="sequence-ativa"
    />
  );

  const resumo = (seq: SequenceWithCounts) =>
    `${contagem(seq.stepCount, "etapa", "etapas")} · ${contagem(seq.enrolledCount, "inscrito", "inscritos")}`;

  const colunas: ColunaDaTabela<SequenceWithCounts>[] = [
    { id: "nome", titulo: "Sequência", principal: true, celula: (seq) => <span className={s.celulaTitulo}>{seq.name}</span> },
    { id: "etapas", titulo: "Etapas", numero: true, celula: (seq) => seq.stepCount },
    { id: "inscritos", titulo: "Inscritos", numero: true, celula: (seq) => seq.enrolledCount },
    { id: "ativa", titulo: "Ativa", interativa: true, celula: interruptor },
  ];

  return (
    <section className={s.secaoDeLista} aria-labelledby="sequencias-titulo" data-testid="sequences-settings">
      <CartaoTopo
        id="sequencias-titulo"
        titulo="Sequências de e-mail"
        apoio="Série de e-mails em etapas, com inscrição de contatos e intervalo próprio."
        acao={
          <Botao
            variante="contorno"
            tamanho="compacto"
            icone={<Plus size={18} strokeWidth={1.5} />}
            onClick={abrirCriacao}
            data-testid="sequence-new"
          >
            Nova sequência
          </Botao>
        }
      />

      {error ? (
        // O testid de erro é o que os e2e procuram para dizer que a tela quebrou.
        <div data-testid="error-state">
          <Aviso tom="erro" titulo="Não foi possível carregar as sequências">
            {error instanceof Error && error.message ? error.message : "Tente de novo em alguns minutos."}
          </Aviso>
        </div>
      ) : (
        <Tabela<SequenceWithCounts>
          rotulo="Sequências de e-mail"
          linhas={sequences ?? []}
          chave={(seq) => seq.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          // No celular o interruptor mora no lado do item, e botão dentro de botão não vale:
          // abrir as etapas fica no "...".
          aoAbrir={noCelular ? undefined : setSelected}
          vazio={
            <EstadoVazio
              forma="tabela"
              nivelTitulo={3}
              icone={<GitBranch size={20} strokeWidth={1.5} />}
              oQueFalta="Nenhuma sequência ainda"
              porQueImporta="Comece do zero em Nova sequência ou use um modelo pronto da Biblioteca."
              acao={<LinkBiblioteca categoria="email_sequence" />}
            />
          }
          // O "..." fica à vista no toque e aparece no foco do teclado (INT-25: a lixeira
          // de antes só aparecia com o mouse em cima).
          acoes={(seq) => (
            <MenuDaLinha rotulo={`Ações para ${seq.name}`} testId="sequence-acoes">
              <DropdownMenuItem onSelect={() => setSelected(seq)} data-testid="sequence-abrir">
                <ListOrdered className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Ver etapas
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPendingDelete(seq)} data-testid="sequence-excluir">
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Excluir
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{ titulo: (seq) => seq.name, detalhe: resumo, lado: interruptor }}
          atributosDaLinha={(seq) => ({ "data-testid": "sequence-row", "data-nome": seq.name })}
        />
      )}

      <SequenceSheet sequence={selected} onOpenChange={(open) => !open && setSelected(null)} />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nova sequência</DialogTitle>
            <DialogDescription>
              Dê um nome à sequência. As etapas de e-mail entram depois, e nada é enviado enquanto
              você não ligá-la.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <Campo
              id="sequencia-nome"
              rotulo="Nome da sequência"
              placeholder="Ex.: Boas-vindas aos novos clientes"
              autoComplete="off"
              value={newName}
              erro={erroDoNome}
              onChange={(e) => {
                setNewName(e.target.value);
                setErroDoNome(undefined);
              }}
              autoFocus
            />
            <DialogFooter className="mt-6 gap-2">
              <Botao variante="contorno" onClick={() => setCreateOpen(false)}>Cancelar</Botao>
              <Botao type="submit" carregando={saveSequence.isPending} data-testid="sequence-criar">
                Criar sequência
              </Botao>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Confirmar
        aberto={!!pendingDelete}
        titulo="Excluir esta sequência?"
        descricao={
          pendingDelete
            ? `"${pendingDelete.name}" para de enviar: os contatos inscritos deixam de receber os e-mails dela, e as etapas são apagadas.`
            : null
        }
        acao="Excluir sequência"
        aoConfirmar={excluir}
        aoFechar={() => setPendingDelete(null)}
        testId="sequence-excluir-confirmar"
      />
    </section>
  );
}
