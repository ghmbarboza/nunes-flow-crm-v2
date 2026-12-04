import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, CircleAlert, Plus, Trash2, Zap } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AreaTexto, Botao, BotaoIcone, Campo, CampoDeEscolha, Cartao } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { s } from "@/components/settings/automacoes/estilos";
import { errosDaAutomacao, temErro, type ErrosDaAutomacao } from "@/components/settings/automacoes/validacao";
import {
  ACTIONS, TRIGGERS, useSaveAutomation,
  type Automation, type AutomationAction, type AutomationCondition, type ActionType, type TriggerType,
} from "@/hooks/useAutomations";
import { useEmailTemplates } from "@/hooks/useEmailTemplates";
import { useEmailSequences } from "@/hooks/useEmailSequences";
import { useTags } from "@/hooks/useTags";
import { useStages } from "@/hooks/useDeals";
import { useCaptureFormTargets } from "@/hooks/useCaptureForms";
import { useWhatsAppSetup } from "@/hooks/useWhatsAppConfig";
import { podeIniciarConversa, rotuloDaConta, useChannelAccounts } from "@/hooks/useChannelAccounts";
import { rotuloOrigem, useContactSources } from "@/hooks/useContactSources";

/** O que a lista precisa para destacar a linha salva: o id na edição, o nome na criação. */
export type AutomacaoSalva = { id?: string; nome: string };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation?: Automation | null;
  /** Depois de gravar: a lista destaca a linha (sem aviso de sucesso). */
  aoSalvar?: (salva: AutomacaoSalva) => void;
}

const NUMERO_AUTOMATICO = "__auto__";
const OUTRO_CAMPO = "__custom__";

/** Campos que as condições costumam usar; "Origem" é o que separa formulário, anúncio, indicação. */
const CAMPOS_CONDICAO = [
  { value: "source", label: "Origem" },
  { value: "status", label: "Status" },
  { value: "email", label: "E-mail" },
  { value: "phone", label: "Telefone" },
  { value: "title", label: "Título (negócio)" },
  { value: "stage_id", label: "Etapa" },
] as const;

const COMPARACOES: { value: AutomationCondition["op"]; label: string }[] = [
  { value: "eq", label: "igual a" },
  { value: "neq", label: "diferente de" },
  { value: "contains", label: "contém" },
];

/** As props de erro do gatilho de um Select dentro do `CampoDeEscolha`. */
const erroNoGatilho = (id: string, erro?: string) =>
  erro ? { "aria-invalid": true, "aria-describedby": `${id}-erro` } : {};

/** "Proposta · Funil de vendas": o nome da etapa com o do funil, quando ele é conhecido. */
const rotuloDaEtapa = (nome: string, funilId: string, nomeDoFunil: ReadonlyMap<string, string>) =>
  nomeDoFunil.has(funilId) ? `${nome} · ${nomeDoFunil.get(funilId)}` : nome;

/**
 * "Pelo número": qual conta de WhatsApp dispara a ação. Vazio = automático
 * (primeiro número que pode iniciar conversa, Evolution > Meta > Zernio). É o
 * que permite abordar por um número e continuar a conversa por outro: cada
 * ação do fluxo aponta o seu.
 */
function SeletorDeNumero({ id, value, onChange }: { id: string; value: string; onChange: (id: string) => void }) {
  const { data: contas } = useChannelAccounts();
  const elegiveis = (contas ?? []).filter(podeIniciarConversa);
  const semNumero = elegiveis.length === 0;
  return (
    <CampoDeEscolha
      id={id}
      rotulo="Pelo número"
      dica={
        semNumero
          ? "Nenhum número com papel ativo. Em Configurações › Canais, marque um número como “Responde e prospecta”."
          : undefined
      }
    >
      <Select value={value || NUMERO_AUTOMATICO} onValueChange={(v) => onChange(v === NUMERO_AUTOMATICO ? "" : v)}>
        {/* Com a dica à vista, o leitor de tela a ouve junto com a escolha. */}
        <SelectTrigger
          id={id}
          className={classesCampo.gatilho}
          aria-describedby={semNumero ? `${id}-dica` : undefined}
          data-testid="action-channel-account"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NUMERO_AUTOMATICO}>Automático (primeiro número que pode iniciar conversa)</SelectItem>
          {elegiveis.map((c) => <SelectItem key={c.id} value={c.id}>{rotuloDaConta(c)}</SelectItem>)}
        </SelectContent>
      </Select>
    </CampoDeEscolha>
  );
}

/** O campo certo para o parâmetro de cada tipo de ação, com o erro dele. */
function ActionParam({ indice, action, erro, onChange }: {
  indice: number;
  action: AutomationAction;
  erro?: string;
  onChange: (params: Record<string, string>) => void;
}) {
  const { data: templates } = useEmailTemplates();
  const { data: sequences } = useEmailSequences();
  const { data: tags } = useTags();
  const { data: stages } = useStages();
  const { data: destinos } = useCaptureFormTargets();
  const { data: canal } = useWhatsAppSetup();
  const meta = ACTIONS.find((a) => a.value === action.type)!;
  const value = action.params[meta.param] ?? "";
  const set = (v: string) => onChange({ [meta.param]: v });
  const id = `acao-param-${indice}`;
  const idNumero = `acao-numero-${indice}`;

  // Ações de WhatsApp guardam dois parâmetros: o texto e o número. `set` acima
  // substitui o objeto inteiro, então aqui o patch é mesclado à mão.
  const mesclar = (patch: Record<string, string>) => onChange({ ...action.params, ...patch });
  const numero = action.params.channel_account_id ?? "";

  if (action.type === "ai_outreach") {
    const provider = canal?.configured ? canal.provider : null;
    return (
      <>
        <AreaTexto
          id={id}
          rotulo={meta.paramLabel}
          linhas={2}
          value={value}
          onChange={(e) => mesclar({ instruction: e.target.value })}
          placeholder="Ex.: diga que viu o pedido pelo site e pergunte o melhor horário para uma ligação"
          dica={
            provider === "evolution"
              ? "Atenção: pelo Evolution (não oficial) a abordagem ativa tem alto risco de bloqueio do número da empresa."
              : provider === "meta_official" || provider === "zernio"
                ? "Canal oficial: sai o modelo aprovado escolhido em Configurações › IA › Abordagem ativa; a instrução vale quando o cliente responder."
                : "Nenhum canal de WhatsApp conectado: a ação vai falhar até conectar um em Configurações › Canais."
          }
        />
        <SeletorDeNumero id={idNumero} value={numero} onChange={(n) => mesclar({ channel_account_id: n })} />
      </>
    );
  }

  if (action.type === "send_whatsapp") {
    return (
      <>
        <AreaTexto
          id={id}
          rotulo={meta.paramLabel}
          linhas={3}
          value={value}
          onChange={(e) => mesclar({ message: e.target.value })}
          placeholder="Ex.: Oi {{contact.first_name}}, aqui é do suporte. Vi que você falou com o comercial e já estou acompanhando o seu caso."
          data-testid="action-whatsapp-message"
          erro={erro}
          dica={
            <>
              Aceita {"{{contact.first_name}}"}, {"{{contact.name}}"} e {"{{contact.company_name}}"}. Entra na fila de
              envio e sai em poucos minutos. Pela Meta e pelo Zernio só é entregue dentro da janela de 24 horas de uma
              conversa já aberta; a falha fica em Mensagens agendadas. A conversa fica com a IA para a resposta.
            </>
          }
        />
        <SeletorDeNumero id={idNumero} value={numero} onChange={(n) => mesclar({ channel_account_id: n })} />
      </>
    );
  }

  // "Mover negócio de etapa" segue só com as etapas do funil padrão (ampliar mudaria o que
  // pode ser gravado), mas cada uma diz o funil, como a condição "Etapa".
  const nomeDoFunil = new Map((destinos?.pipelines ?? []).map((f) => [f.id, f.name]));
  const options =
    action.type === "send_email" ? (templates ?? []).map((t) => ({ value: t.id, label: t.name }))
    : action.type === "start_sequence" ? (sequences ?? []).map((sq) => ({ value: sq.id, label: sq.name }))
    : action.type === "add_tag" ? (tags ?? []).map((t) => ({ value: t.id, label: t.name }))
    : action.type === "move_deal"
      ? (stages ?? []).map((st) => ({ value: st.id, label: rotuloDaEtapa(st.name, st.pipeline_id, nomeDoFunil) }))
    : null;

  if (!options) {
    return <Campo id={id} rotulo={meta.paramLabel} value={value} onChange={(e) => set(e.target.value)} erro={erro} />;
  }

  return (
    <CampoDeEscolha id={id} rotulo={meta.paramLabel} erro={erro}>
      <Select value={value} onValueChange={set}>
        <SelectTrigger id={id} className={classesCampo.gatilho} {...erroNoGatilho(id, erro)}>
          <SelectValue placeholder="Escolha" />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </CampoDeEscolha>
  );
}

/**
 * A etapa da condição numa lista, com o nome do funil (INT-24): antes pedia o id digitado.
 * O valor gravado é o mesmo id. Um id que não está mais em nenhum funil continua escolhido,
 * com o aviso de que a etapa saiu.
 */
function EscolhaDaEtapa({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { data: destinos } = useCaptureFormTargets();
  const funis = destinos?.pipelines ?? [];
  const nomeDoFunil = new Map(funis.map((f) => [f.id, f.name]));
  const ordemDoFunil = new Map(funis.map((f, i) => [f.id, i]));
  const etapas = [...(destinos?.stages ?? [])].sort(
    (a, b) => (ordemDoFunil.get(a.pipeline_id) ?? 0) - (ordemDoFunil.get(b.pipeline_id) ?? 0) || a.order - b.order,
  );
  const sumiu = !!value && !!destinos && !etapas.some((e) => e.id === value);
  return (
    <CampoDeEscolha id={id} rotulo="Etapa">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className={classesCampo.gatilho} data-testid="condition-stage">
          <SelectValue placeholder="Escolha a etapa" />
        </SelectTrigger>
        <SelectContent>
          {sumiu ? <SelectItem value={value}>Etapa que não existe mais</SelectItem> : null}
          {etapas.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              {rotuloDaEtapa(e.name, e.pipeline_id, nomeDoFunil)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </CampoDeEscolha>
  );
}

export function AutomationBuilderDialog({ open, onOpenChange, automation, aoSalvar }: Props) {
  const isEdit = !!automation;
  const saveAutomation = useSaveAutomation();
  const corpo = useRef<HTMLDivElement>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [trigger, setTrigger] = useState<TriggerType>("contact_created");
  const [conditions, setConditions] = useState<AutomationCondition[]>([]);
  const [actions, setActions] = useState<AutomationAction[]>([]);
  // Depois da primeira tentativa de salvar, os erros seguem o que a pessoa corrige.
  const [tentou, setTentou] = useState(false);
  const { data: origens } = useContactSources();

  useEffect(() => {
    if (!open) return;
    setName(automation?.name ?? "");
    setDescription(automation?.description ?? "");
    const t = automation?.trigger as { type?: TriggerType } | null;
    setTrigger(t?.type ?? "contact_created");
    setConditions((automation?.conditions as unknown as AutomationCondition[] | null) ?? []);
    setActions((automation?.actions as unknown as AutomationAction[] | null) ?? []);
    setTentou(false);
  }, [open, automation]);

  const erros: ErrosDaAutomacao = tentou ? errosDaAutomacao(name, actions) : { porAcao: [] };

  const addCondition = () => setConditions([...conditions, { field: "", op: "eq", value: "" }]);
  const addAction = () => setActions([...actions, { type: "send_email", params: {} }]);
  const mudarCondicao = (i: number, patch: Partial<AutomationCondition>) =>
    setConditions(conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const submit = async () => {
    const achados = errosDaAutomacao(name, actions);
    if (temErro(achados)) {
      setTentou(true);
      // O foco vai ao primeiro campo com erro (ou ao "Adicionar ação"), para quem usa o teclado.
      requestAnimationFrame(() => {
        const alvo = corpo.current?.querySelector<HTMLElement>(
          "[data-invalido] input, [data-invalido] textarea, [data-invalido] button, [data-falta-acao]",
        );
        alvo?.focus();
      });
      return;
    }
    try {
      await saveAutomation.mutateAsync({
        id: automation?.id,
        name: name.trim(),
        description: description.trim() || null,
        trigger: { type: trigger },
        conditions: conditions.filter((c) => c.field.trim()),
        actions,
      });
      // Sem aviso de sucesso: a linha nova (ou mudada) brilha na lista.
      aoSalvar?.({ id: automation?.id, nome: name.trim() });
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a automação.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar automação" : "Nova automação"}</DialogTitle>
          <DialogDescription>Quando o gatilho acontecer e as condições baterem, as ações rodam.</DialogDescription>
        </DialogHeader>

        <div ref={corpo} className={s.pilha}>
          <div className={s.grade} data-colunas="2">
            <Campo
              id="auto-name"
              rotulo="Nome"
              value={name}
              onChange={(e) => setName(e.target.value)}
              erro={erros.nome}
              autoFocus
            />
            <Campo
              id="auto-desc"
              rotulo="Descrição (opcional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {/* Gatilho */}
          <Cartao tom="canvas" recheio="compacto" ariaLabelledby="auto-quando">
            <h3 id="auto-quando" className={s.blocoTitulo}>
              <Zap size={18} strokeWidth={1.5} aria-hidden="true" />
              Quando
            </h3>
            <CampoDeEscolha id="auto-gatilho" rotulo="Gatilho">
              <Select value={trigger} onValueChange={(v) => setTrigger(v as TriggerType)}>
                <SelectTrigger id="auto-gatilho" className={classesCampo.gatilho} data-testid="automation-trigger">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIGGERS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
          </Cartao>

          <div className={s.seta} aria-hidden="true">
            <ArrowDown size={18} strokeWidth={1.5} />
          </div>

          {/* Condições */}
          <Cartao tom="canvas" recheio="compacto" ariaLabelledby="auto-se">
            <div className={s.blocoTopo}>
              <h3 id="auto-se" className={s.blocoTitulo}>Se (opcional)</h3>
              <Botao variante="contorno" tamanho="compacto" icone={<Plus size={18} strokeWidth={1.5} />} onClick={addCondition}>
                Adicionar condição
              </Botao>
            </div>
            {conditions.length === 0 ? (
              <p className={s.nota}>Sem condições: roda sempre que o gatilho acontecer.</p>
            ) : (
              conditions.map((cond, i) => {
                const conhecido = CAMPOS_CONDICAO.some((f) => f.value === cond.field);
                return (
                  <div key={i} className={s.item} data-testid="automation-condition">
                    <div className={s.linhaDoItem}>
                      <div className={s.camposDoItem} data-colunas="3">
                        <CampoDeEscolha id={`cond-campo-${i}`} rotulo="Campo">
                          <Select
                            value={cond.field && conhecido ? cond.field : OUTRO_CAMPO}
                            onValueChange={(v) => {
                              const field = v === OUTRO_CAMPO ? "" : v;
                              // A etapa é um id da lista: o texto digitado antes não vale lá.
                              mudarCondicao(i, field === "stage_id" && cond.field !== "stage_id" ? { field, value: "" } : { field });
                            }}
                          >
                            <SelectTrigger id={`cond-campo-${i}`} className={classesCampo.gatilho}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {CAMPOS_CONDICAO.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}
                              <SelectItem value={OUTRO_CAMPO}>Outro campo…</SelectItem>
                            </SelectContent>
                          </Select>
                        </CampoDeEscolha>
                        <CampoDeEscolha id={`cond-op-${i}`} rotulo="Comparação">
                          <Select value={cond.op} onValueChange={(v) => mudarCondicao(i, { op: v as AutomationCondition["op"] })}>
                            <SelectTrigger id={`cond-op-${i}`} className={classesCampo.gatilho}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {COMPARACOES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </CampoDeEscolha>
                        {cond.field === "stage_id" ? (
                          <EscolhaDaEtapa id={`cond-valor-${i}`} value={cond.value} onChange={(v) => mudarCondicao(i, { value: v })} />
                        ) : (
                          <Campo
                            id={`cond-valor-${i}`}
                            rotulo="Valor"
                            placeholder={cond.field === "source" ? "Ex.: capture_form" : undefined}
                            value={cond.value}
                            list={cond.field === "source" ? "origens-conhecidas" : undefined}
                            onChange={(e) => mudarCondicao(i, { value: e.target.value })}
                          />
                        )}
                      </div>
                      <BotaoIcone
                        rotulo="Remover condição"
                        variante="discreto"
                        icone={<Trash2 size={18} strokeWidth={1.5} />}
                        onClick={() => setConditions(conditions.filter((_, j) => j !== i))}
                      />
                    </div>
                    {!conhecido && (
                      <Campo
                        id={`cond-outro-${i}`}
                        rotulo="Nome do campo"
                        placeholder="Ex.: city"
                        value={cond.field}
                        onChange={(e) => mudarCondicao(i, { field: e.target.value })}
                      />
                    )}
                    {cond.field === "source" && (
                      <datalist id="origens-conhecidas">
                        {(origens ?? []).map((o) => <option key={o} value={o}>{rotuloOrigem(o)}</option>)}
                      </datalist>
                    )}
                  </div>
                );
              })
            )}
          </Cartao>

          <div className={s.seta} aria-hidden="true">
            <ArrowDown size={18} strokeWidth={1.5} />
          </div>

          {/* Ações */}
          <Cartao tom="canvas" recheio="compacto" ariaLabelledby="auto-entao">
            <div className={s.blocoTopo}>
              <h3 id="auto-entao" className={s.blocoTitulo}>Então</h3>
              <Botao
                variante="contorno"
                tamanho="compacto"
                icone={<Plus size={18} strokeWidth={1.5} />}
                onClick={addAction}
                aria-describedby={erros.acoes ? "auto-acoes-erro" : undefined}
                data-falta-acao={erros.acoes ? "" : undefined}
              >
                Adicionar ação
              </Botao>
            </div>
            {actions.length === 0 ? (
              erros.acoes ? (
                <p id="auto-acoes-erro" className={s.erro}>
                  <CircleAlert size={16} strokeWidth={2} aria-hidden="true" />
                  {erros.acoes}
                </p>
              ) : (
                <p className={s.nota}>Adicione ao menos uma ação.</p>
              )
            ) : (
              actions.map((action, i) => (
                <div key={i} className={s.item} data-testid="automation-action">
                  <div className={s.linhaDoItem}>
                    <CampoDeEscolha id={`acao-tipo-${i}`} rotulo={`Ação ${i + 1}`}>
                      <Select
                        value={action.type}
                        onValueChange={(v) => setActions(actions.map((a, j) => (j === i ? { type: v as ActionType, params: {} } : a)))}
                      >
                        <SelectTrigger id={`acao-tipo-${i}`} className={classesCampo.gatilho} data-testid="action-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ACTIONS.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </CampoDeEscolha>
                    <BotaoIcone
                      rotulo="Remover ação"
                      variante="discreto"
                      icone={<Trash2 size={18} strokeWidth={1.5} />}
                      onClick={() => setActions(actions.filter((_, j) => j !== i))}
                    />
                  </div>
                  <ActionParam
                    indice={i}
                    action={action}
                    erro={erros.porAcao[i]}
                    onChange={(params) => setActions(actions.map((a, j) => (j === i ? { ...a, params } : a)))}
                  />
                </div>
              ))
            )}
          </Cartao>
        </div>

        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={() => onOpenChange(false)}>Cancelar</Botao>
          <Botao onClick={submit} carregando={saveAutomation.isPending} data-testid="automation-salvar">
            {isEdit ? "Salvar" : "Criar automação"}
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
