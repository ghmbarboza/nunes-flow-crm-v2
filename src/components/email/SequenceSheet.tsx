import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, UserPlus } from "lucide-react";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Botao, BotaoIcone, Campo, CampoDeEscolha, Cartao, Esqueleto, EstadoVazio } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { EnrollDialog } from "@/components/email/EnrollDialog";
import { Confirmar } from "@/components/settings/Confirmar";
import { contagem, s } from "@/components/settings/automacoes/estilos";
import { useEmailTemplates } from "@/hooks/useEmailTemplates";
import {
  useDeleteSequenceStep, useSaveSequenceStep, useSequenceSteps,
  type SequenceStepWithTemplate, type SequenceWithCounts,
} from "@/hooks/useEmailSequences";

const SEM_MODELO = "__none__";

type EtapaNaLista = { step: SequenceStepWithTemplate; indice: number };

const mensagemDoErro = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

interface Props {
  sequence: SequenceWithCounts | null;
  onOpenChange: (open: boolean) => void;
}

/**
 * As etapas de uma sequência de e-mail, na gaveta: inscrever contatos, criar, ajustar e
 * remover etapas. Grava como antes (o mesmo `useSaveSequenceStep`, na hora); a falha avisa.
 */
export function SequenceSheet({ sequence, onOpenChange }: Props) {
  const { data: steps, isLoading } = useSequenceSteps(sequence?.id ?? null);
  const { data: templates } = useEmailTemplates();
  // Duas instâncias: o giro da "Nova etapa" não acende enquanto um campo de outra etapa grava.
  const criarEtapa = useSaveSequenceStep();
  const salvarEtapa = useSaveSequenceStep();
  const deleteStep = useDeleteSequenceStep();
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [removendo, setRemovendo] = useState<EtapaNaLista | null>(null);

  const addStep = async () => {
    if (!sequence) return;
    try {
      await criarEtapa.mutateAsync({
        sequence_id: sequence.id,
        delay_days: (steps?.length ?? 0) === 0 ? 0 : 3,
        template_id: null,
        order: steps?.length ?? 0,
      });
    } catch (error) {
      toast.error(mensagemDoErro(error, "Não foi possível adicionar a etapa."));
    }
  };

  // Grava na hora, como antes. A falha avisa: antes ela passava em silêncio, e a gaveta
  // seguia mostrando um valor que não estava gravado. Cada gravação tem o seu aviso.
  const salvar = (step: SequenceStepWithTemplate, mudanca: { delay_days?: number; template_id?: string | null }) => {
    if (!sequence) return;
    salvarEtapa
      .mutateAsync({
        id: step.id,
        sequence_id: sequence.id,
        delay_days: mudanca.delay_days ?? step.delay_days,
        template_id: mudanca.template_id !== undefined ? mudanca.template_id : step.template_id,
        order: step.order,
      })
      .catch((error: unknown) => toast.error(mensagemDoErro(error, "Não foi possível salvar a etapa. Tente de novo.")));
  };

  // Sem aviso de sucesso: a etapa some da lista. Na falha, avisa e a pergunta fica aberta.
  const remover = async () => {
    if (!removendo || !sequence) return;
    try {
      await deleteStep.mutateAsync({ id: removendo.step.id, sequence_id: sequence.id });
    } catch (error) {
      toast.error(mensagemDoErro(error, "Não foi possível remover a etapa. Tente de novo."));
      throw error;
    }
  };

  const lista = steps ?? [];

  return (
    <>
      <Sheet open={!!sequence} onOpenChange={onOpenChange}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg" data-testid="sequencia-gaveta">
          {sequence && (
            <>
              <SheetHeader className="text-left">
                <SheetTitle>{sequence.name}</SheetTitle>
                <SheetDescription>
                  {contagem(sequence.enrolledCount, "contato inscrito", "contatos inscritos")}. Os e-mails saem em
                  ordem, cada um depois dos dias marcados na etapa.
                </SheetDescription>
              </SheetHeader>

              <div className={s.gaveta}>
                <Botao
                  variante="contorno"
                  largo
                  icone={<UserPlus size={18} strokeWidth={1.5} />}
                  onClick={() => setEnrollOpen(true)}
                  data-testid="sequencia-inscrever"
                >
                  Inscrever contatos
                </Botao>

                <div className={s.blocoTopo}>
                  <h3 className={s.blocoTitulo}>Etapas</h3>
                  <Botao
                    variante="contorno"
                    tamanho="compacto"
                    icone={<Plus size={18} strokeWidth={1.5} />}
                    onClick={addStep}
                    carregando={criarEtapa.isPending}
                    data-testid="sequencia-nova-etapa"
                  >
                    Nova etapa
                  </Botao>
                </div>

                {isLoading ? (
                  <div className={s.pilha} role="status">
                    <span className="sr-only">Carregando as etapas</span>
                    <Esqueleto forma="bloco" altura={148} raio="card" />
                    <Esqueleto forma="bloco" altura={148} raio="card" />
                  </div>
                ) : lista.length === 0 ? (
                  <EstadoVazio
                    compacto
                    nivelTitulo={4}
                    oQueFalta="Nenhuma etapa ainda"
                    porQueImporta="Adicione o primeiro e-mail da sequência em Nova etapa."
                    acao={null}
                  />
                ) : (
                  <ol className={s.etapasDaSequencia}>
                    {lista.map((step, indice) => {
                      const numero = indice + 1;
                      const idDias = `etapa-${step.id}-dias`;
                      const idModelo = `etapa-${step.id}-modelo`;
                      return (
                        <Cartao
                          as="li"
                          key={step.id}
                          tom="canvas"
                          recheio="compacto"
                          ariaLabelledby={`etapa-${step.id}-titulo`}
                          data-testid="sequencia-etapa"
                        >
                          <div className={s.blocoTopo}>
                            <h4 id={`etapa-${step.id}-titulo`} className={s.blocoTitulo}>
                              {`${numero}ª etapa`}
                            </h4>
                            <BotaoIcone
                              rotulo={`Remover a ${numero}ª etapa`}
                              variante="discreto"
                              icone={<Trash2 size={18} strokeWidth={1.5} />}
                              onClick={() => setRemovendo({ step, indice })}
                              data-testid="sequencia-etapa-remover"
                            />
                          </div>
                          <div className={s.grade} data-colunas="2">
                            <Campo
                              id={idDias}
                              rotulo="Enviar após (dias)"
                              type="number"
                              min="0"
                              inputMode="numeric"
                              defaultValue={step.delay_days}
                              dica={indice === 0 ? "Dias depois da inscrição. Com 0, sai na hora." : "Dias depois do e-mail anterior."}
                              onBlur={(e) => {
                                const dias = Math.max(0, Number(e.target.value) || 0);
                                if (dias !== step.delay_days) salvar(step, { delay_days: dias });
                              }}
                            />
                            <CampoDeEscolha id={idModelo} rotulo="Modelo de e-mail">
                              <Select
                                value={step.template_id ?? SEM_MODELO}
                                onValueChange={(valor) => salvar(step, { template_id: valor === SEM_MODELO ? null : valor })}
                              >
                                <SelectTrigger id={idModelo} className={classesCampo.gatilho}>
                                  <SelectValue placeholder="Escolha" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={SEM_MODELO}>Sem modelo</SelectItem>
                                  {(templates ?? []).map((t) => (
                                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </CampoDeEscolha>
                          </div>
                        </Cartao>
                      );
                    })}
                  </ol>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Confirmar
        aberto={!!removendo}
        titulo="Remover esta etapa?"
        descricao={
          removendo
            ? `O e-mail da ${removendo.indice + 1}ª etapa deixa de sair para os contatos inscritos. As outras etapas seguem.`
            : null
        }
        acao="Remover etapa"
        aoConfirmar={remover}
        aoFechar={() => setRemovendo(null)}
        testId="sequencia-etapa-remover-confirmar"
      />

      <EnrollDialog
        sequenceId={enrollOpen ? sequence?.id ?? null : null}
        onOpenChange={setEnrollOpen}
      />
    </>
  );
}
