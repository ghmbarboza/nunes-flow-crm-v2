import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CircleAlert, ChevronLeft, ChevronRight } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AreaTexto, Botao, BotaoLink, Campo, CampoDeEscolha } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { channelMeta } from "@/components/whatsapp/ChannelBadge";
import { useTags } from "@/hooks/useTags";
import { useAudiencePreview, useCreateCampaign } from "@/hooks/useCampaigns";
import { useMessageTemplates } from "@/hooks/useMessageTemplates";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import {
  CHANNEL_CHAR_LIMIT, PROVIDER_LABEL, availableChannels, providersForChannel,
  requiresTemplate, usableProviders,
  type CampaignChannel, type CampaignProvider,
} from "@/lib/campaign-channels";
import { s } from "./estilos";

const ALL = "all";
const TAG = "tag";
const NO_TEMPLATE = "__none__";

const STEPS = ["Canal", "Público", "Mensagem", "Agendamento", "Revisão"] as const;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Provedores realmente configurados na org. */
  activeProviders: { meta: boolean; zernio: boolean };
  /**
   * Quem abriu mostra o resultado (a lista destaca a linha nova). Com ele, a janela não dá
   * aviso de sucesso; sem ele, avisa como sempre.
   */
  aoSalvar?: (salvo: Salvo) => void;
}

const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

export function CampaignFormDialog({ open, onOpenChange, activeProviders, aoSalvar }: Props) {
  const { data: tags } = useTags();
  const createCampaign = useCreateCampaign();

  const channels = useMemo(() => availableChannels(activeProviders), [activeProviders]);

  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    channel: (channels[0] ?? "whatsapp") as CampaignChannel,
    provider: "meta_official" as CampaignProvider,
    name: "",
    message: "",
    audience: ALL as "all" | "tag",
    tagId: "",
    scheduled: "",
    templateName: NO_TEMPLATE,
  });

  // Modelos só existem em WhatsApp; buscar em outro canal seria chamada à toa.
  const templatesEnabled = open && form.channel === "whatsapp";
  const { data: templateData, isLoading: loadingTemplates } = useMessageTemplates(templatesEnabled);
  const approved = (templateData?.templates ?? []).filter((t) => t.status === "APPROVED");

  const providerOptions = useMemo(
    () => providersForChannel(form.channel, activeProviders),
    [form.channel, activeProviders],
  );

  const audienceEnabled = open && step >= 1;
  const { data: audienceCount, isLoading: loadingAudience } = useAudiencePreview(
    form.channel,
    form.audience,
    form.audience === TAG ? form.tagId || null : null,
    audienceEnabled && (form.audience === ALL || !!form.tagId),
  );

  useEffect(() => {
    if (!open) return;
    const first = availableChannels(activeProviders)[0] ?? "whatsapp";
    setStep(0);
    setForm({
      channel: first as CampaignChannel,
      provider: (usableProviders(first, activeProviders)[0] ?? "meta_official") as CampaignProvider,
      name: "", message: "", audience: ALL, tagId: "", scheduled: "",
      templateName: NO_TEMPLATE,
    });
  }, [open, activeProviders]);

  /** Trocar de canal pode invalidar o provedor escolhido: volta ao primeiro válido. */
  const changeChannel = (channel: CampaignChannel) => {
    const usable = usableProviders(channel, activeProviders);
    setForm((f) => ({
      ...f,
      channel,
      provider: (usable.includes(f.provider) ? f.provider : usable[0] ?? "meta_official") as CampaignProvider,
      templateName: NO_TEMPLATE,
    }));
  };

  const selectedTemplate = approved.find((t) => t.name === form.templateName) ?? null;
  const templateRequired = requiresTemplate(form.channel, form.provider);
  const paramCount = (form.message.match(/\{\{(\w+)\}\}/g) ?? []).length;
  const charLimit = CHANNEL_CHAR_LIMIT[form.channel];
  const overLimit = !!charLimit && form.message.length > charLimit;
  const canal = channelMeta(form.channel).label;

  /** Motivo de o passo atual não poder avançar, ou null se está tudo certo. */
  const blockedReason = (): string | null => {
    if (step === 0) {
      if (!form.channel) return "Escolha o canal da campanha.";
      if (!usableProviders(form.channel, activeProviders).includes(form.provider)) {
        return "Escolha um provedor disponível para este canal.";
      }
    }
    if (step === 1) {
      if (form.audience === TAG && !form.tagId) return "Escolha a tag do público.";
      if (audienceCount === 0) return "Nenhum contato alcançável neste canal para o público escolhido.";
    }
    if (step === 2) {
      if (!form.name.trim()) return "Informe o nome da campanha.";
      if (!form.message.trim()) return "Escreva a mensagem.";
      if (overLimit) return `A mensagem passa do limite de ${charLimit} caracteres do canal.`;
      if (templateRequired && !selectedTemplate) {
        return "Campanhas de WhatsApp pelo Zernio exigem um modelo aprovado.";
      }
      if (selectedTemplate && selectedTemplate.param_count !== paramCount) {
        return `O modelo espera ${plural(selectedTemplate.param_count, "variável", "variáveis")}, mas a mensagem tem ${paramCount}.`;
      }
    }
    return null;
  };

  const blocked = blockedReason();
  const isLast = step === STEPS.length - 1;

  const submit = async () => {
    // Antes de gravar: a lista espera recarregar depois disto para destacar a linha.
    const desde = Date.now();
    try {
      const { id, total } = await createCampaign.mutateAsync({
        name: form.name.trim(),
        message_template: form.message.trim(),
        audience_type: form.audience,
        source_tag_id: form.audience === TAG ? form.tagId : null,
        scheduled_at: form.scheduled ? new Date(form.scheduled).toISOString() : null,
        channel: form.channel,
        provider: form.provider,
        template_name: selectedTemplate?.name ?? null,
        template_language: selectedTemplate?.language ?? null,
      });
      if (aoSalvar) aoSalvar({ id, criado: true, desde });
      else toast.success(`Campanha criada com ${plural(total, "destinatário", "destinatários")}.`);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a campanha.");
    }
  };

  if (channels.length === 0) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nenhum canal disponível</DialogTitle>
            <DialogDescription>
              Para disparar campanhas, conecte a API Oficial da Meta ou o Zernio em Configurações › Canais.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className={s.rodape} data-fim="">
            <Botao variante="contorno" onClick={() => onOpenChange(false)}>Voltar</Botao>
            <BotaoLink to="/settings/canais" onClick={() => onOpenChange(false)}>Configurar canais</BotaoLink>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  const tagEscolhida = (tags ?? []).find((t) => t.id === form.tagId)?.name;
  const revisao: [string, string][] = [
    ["Nome", form.name],
    ["Canal", canal],
    ["Provedor", PROVIDER_LABEL[form.provider]],
    ["Público", form.audience === ALL ? "Todos alcançáveis no canal" : `Tag: ${tagEscolhida ?? "não escolhida"}`],
    ["Destinatários", loadingAudience ? "Calculando…" : `${audienceCount ?? 0}`],
    ["Modelo", selectedTemplate ? `${selectedTemplate.name} (${selectedTemplate.language})` : "Sem modelo"],
    ["Envio", form.scheduled ? new Date(form.scheduled).toLocaleString("pt-BR") : "Manual (rascunho)"],
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No celular a janela rola por dentro: o avançar fica alcançável. */}
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="campanha-janela">
        <div className={s.formulario}>
          <DialogHeader>
            <DialogTitle>Nova campanha</DialogTitle>
            <DialogDescription>
              Passo {step + 1} de {STEPS.length}: {STEPS[step]}
            </DialogDescription>
          </DialogHeader>

          <div className={s.trilha} aria-hidden="true">
            {STEPS.map((label, i) => (
              <span key={label} className={s.passo} data-feito={i <= step ? "" : undefined} />
            ))}
          </div>

          {/* ---- Passo 1: canal e provedor ---- */}
          {step === 0 && (
            <>
              <CampoDeEscolha id="camp-channel" rotulo="Canal">
                <Select value={form.channel} onValueChange={(v) => changeChannel(v as CampaignChannel)}>
                  <SelectTrigger id="camp-channel" className={classesCampo.gatilho}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {channels.map((ch) => (
                      <SelectItem key={ch} value={ch}>{channelMeta(ch).label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CampoDeEscolha>

              {/* Rádio de verdade: as setas andam entre os provedores, e o indisponível diz o porquê. */}
              <fieldset className={s.grupo}>
                <legend className={s.legenda}>Enviar por</legend>
                {providerOptions.map((opt) => {
                  const desligada = !!opt.unavailableReason;
                  const idNome = `camp-provider-${opt.value}-nome`;
                  const idMotivo = `camp-provider-${opt.value}-motivo`;
                  return (
                    <label key={opt.value} className={s.opcao} data-desligada={desligada ? "" : undefined}>
                      <input
                        type="radio"
                        name="camp-provider"
                        value={opt.value}
                        className={s.radio}
                        checked={form.provider === opt.value}
                        disabled={desligada}
                        // O nome é o do provedor; o porquê de estar desligado vem como descrição.
                        aria-labelledby={idNome}
                        aria-describedby={desligada ? idMotivo : undefined}
                        onChange={() => setForm({ ...form, provider: opt.value })}
                      />
                      <span className={s.opcaoTextos}>
                        <span id={idNome} className={s.opcaoNome}>{opt.label}</span>
                        {opt.unavailableReason && (
                          <span id={idMotivo} className={s.opcaoMotivo}>{opt.unavailableReason}</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            </>
          )}

          {/* ---- Passo 2: público ---- */}
          {step === 1 && (
            <>
              <CampoDeEscolha id="camp-audience" rotulo="Público">
                <Select
                  value={form.audience}
                  onValueChange={(v) => setForm({ ...form, audience: v as "all" | "tag" })}
                >
                  <SelectTrigger id="camp-audience" className={classesCampo.gatilho}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Todos alcançáveis no {canal}</SelectItem>
                    <SelectItem value={TAG}>Por tag</SelectItem>
                  </SelectContent>
                </Select>
              </CampoDeEscolha>

              {form.audience === TAG && (
                <CampoDeEscolha id="camp-tag" rotulo="Tag">
                  <Select value={form.tagId} onValueChange={(v) => setForm({ ...form, tagId: v })}>
                    <SelectTrigger id="camp-tag" className={classesCampo.gatilho}>
                      <SelectValue placeholder="Escolha a tag" />
                    </SelectTrigger>
                    <SelectContent>
                      {(tags ?? []).map((tag) => (
                        <SelectItem key={tag.id} value={tag.id}>{tag.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CampoDeEscolha>
              )}

              <div className={s.bloco} aria-live="polite" data-testid="campanha-alcance">
                <p className="m-0">
                  {loadingAudience
                    ? "Calculando o alcance…"
                    : audienceCount === undefined
                      ? "Escolha o público para ver o alcance."
                      : `${plural(audienceCount, "contato alcançável", "contatos alcançáveis")} neste canal.`}
                </p>
                {form.channel !== "whatsapp" && (
                  <p className={`m-0 ${s.blocoApoio}`}>
                    Conta só os contatos que já têm o {canal} registrado, em geral quem já conversou com você por lá.
                  </p>
                )}
              </div>
            </>
          )}

          {/* ---- Passo 3: mensagem ---- */}
          {step === 2 && (
            <>
              <Campo
                id="camp-name"
                rotulo="Nome da campanha"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />

              {form.channel === "whatsapp" && (
                <CampoDeEscolha
                  id="camp-template"
                  rotulo={templateRequired ? "Modelo aprovado" : "Modelo aprovado (opcional)"}
                  dica={
                    templateRequired
                      ? "O WhatsApp não deixa começar conversa com texto livre: pelo Zernio, o modelo é obrigatório."
                      : undefined
                  }
                >
                  <Select
                    value={form.templateName}
                    onValueChange={(v) => setForm({ ...form, templateName: v })}
                    disabled={loadingTemplates}
                  >
                    <SelectTrigger
                      id="camp-template"
                      className={classesCampo.gatilho}
                      aria-describedby={templateRequired ? "camp-template-dica" : undefined}
                    >
                      <SelectValue placeholder={loadingTemplates ? "Carregando…" : "Escolha o modelo"} />
                    </SelectTrigger>
                    <SelectContent>
                      {!templateRequired && (
                        <SelectItem value={NO_TEMPLATE}>Sem modelo (texto livre)</SelectItem>
                      )}
                      {approved.map((tpl) => (
                        <SelectItem key={`${tpl.name}-${tpl.language}`} value={tpl.name}>
                          {tpl.name} · {tpl.language} · {plural(tpl.param_count, "variável", "variáveis")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CampoDeEscolha>
              )}

              <AreaTexto
                id="camp-msg"
                rotulo="Mensagem"
                linhas={4}
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                placeholder="Olá {{nome}}, temos uma novidade para você…"
                erro={overLimit ? `Passa do limite de ${charLimit} caracteres do canal.` : undefined}
                dica={
                  <>
                    Use {"{{nome}}"} e {"{{empresa}}"} para personalizar.
                    {charLimit ? ` ${form.message.length} de ${charLimit} caracteres.` : null}
                    {selectedTemplate && (
                      <> As variáveis viram os valores do modelo, na ordem em que aparecem: ele espera{" "}
                        {selectedTemplate.param_count} e a mensagem tem {paramCount}.</>
                    )}
                  </>
                }
              />
            </>
          )}

          {/* ---- Passo 4: agendamento ---- */}
          {step === 3 && (
            <Campo
              id="camp-schedule"
              rotulo="Agendamento (opcional)"
              type="datetime-local"
              value={form.scheduled}
              onChange={(e) => setForm({ ...form, scheduled: e.target.value })}
              dica="Deixe vazio para criar como rascunho e disparar quando quiser."
            />
          )}

          {/* ---- Passo 5: revisão ---- */}
          {step === 4 && (
            <>
              <dl className={s.revisao} data-testid="campanha-revisao">
                {revisao.map(([label, value]) => (
                  <div key={label} className={s.revisaoLinha}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p className={s.bloco}>
                A campanha é criada como {form.scheduled ? "agendada" : "rascunho"}. O envio de verdade só
                acontece quando você disparar.
              </p>
            </>
          )}

          {blocked && !isLast && (
            <p id="camp-motivo" className={s.motivo} aria-live="polite" data-testid="campanha-motivo">
              <CircleAlert size={16} strokeWidth={2} aria-hidden="true" />
              {blocked}
            </p>
          )}

          <DialogFooter className={s.rodape}>
            <Botao
              variante="contorno"
              icone={step === 0 ? undefined : <ChevronLeft size={18} strokeWidth={1.5} />}
              onClick={() => (step === 0 ? onOpenChange(false) : setStep((v) => v - 1))}
            >
              {step === 0 ? "Cancelar" : "Voltar"}
            </Botao>
            {isLast ? (
              <Botao onClick={submit} carregando={createCampaign.isPending} disabled={!!blocked} data-testid="campanha-criar">
                Criar campanha
              </Botao>
            ) : (
              <Botao
                onClick={() => setStep((v) => v + 1)}
                disabled={!!blocked}
                aria-describedby={blocked ? "camp-motivo" : undefined}
                iconeDepois={<ChevronRight size={18} strokeWidth={1.5} />}
                data-testid="campanha-avancar"
              >
                Avançar
              </Botao>
            )}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
