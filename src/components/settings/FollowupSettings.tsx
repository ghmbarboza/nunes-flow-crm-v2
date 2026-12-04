import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  Aviso, Botao, BotaoIcone, Campo, CampoDeEscolha, Cartao, CartaoTopo, Esqueleto, Estado, EstadoVazio, Tabela,
  type ColunaDaTabela,
} from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { LinkBiblioteca } from "@/components/library/LinkBiblioteca";
import { CampoComVariaveis } from "@/components/CampoComVariaveis";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Interruptor } from "@/components/settings/agenda/pecas";
import { Confirmar } from "@/components/settings/Confirmar";
import { FollowupExecucoes } from "@/components/settings/FollowupExecucoes";
import { ICONE_MENU, contagem, s } from "@/components/settings/automacoes/estilos";
import { VARIAVEIS_FOLLOWUP } from "@/lib/messageVars";
import {
  ON_LIMIT_OPTIONS, useDeleteFollowupStep, useFollowupConfig, useFollowupSteps,
  useSaveFollowupStep, useUploadFollowupMedia, useUpsertFollowupConfig,
  type FollowupStep, type FollowupStepMedia,
} from "@/hooks/useFollowup";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";

const MEDIA_TYPES = [
  { value: "image", label: "Imagem", accept: "image/*" },
  { value: "document", label: "PDF", accept: ".pdf,application/pdf" },
  { value: "video", label: "Vídeo", accept: "video/*" },
] as const;

const SEM_ANEXO = "__none__";

/** A prévia do follow-up é genérica: a régua vale para muitos contatos. */
const VALORES_EXEMPLO = {
  nome: "Maria",
  empresa: "Empresa da Maria",
  agente: "Sabrina",
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type LinhaDaEtapa = { step: FollowupStep; indice: number };

/** A falha de leitura, com o `error-state` que os e2e procuram para dizer que a tela quebrou. */
function ErroDeLeitura({ titulo, erro, aoTentar }: { titulo: string; erro: unknown; aoTentar: () => void }) {
  return (
    <div data-testid="error-state">
      <Aviso
        tom="erro"
        titulo={titulo}
        acao={
          <Botao variante="contorno" tamanho="compacto" onClick={aoTentar}>
            Tentar de novo
          </Botao>
        }
      >
        {erro instanceof Error && erro.message ? erro.message : "Tente de novo em alguns minutos."}
      </Aviso>
    </div>
  );
}

const quandoSai = (step: FollowupStep) => `Após ${contagem(step.delay_hours, "hora", "horas")}`;
const nomeDoAnexo = (step: FollowupStep) =>
  step.media_type
    ? `${MEDIA_TYPES.find((t) => t.value === step.media_type)?.label ?? "Anexo"}: ${step.media_filename ?? step.media_url ?? "arquivo"}`
    : null;

/**
 * A janela de uma etapa: o tempo, a mensagem com as variáveis e o anexo. Grava como a
 * linha antiga gravava (o mesmo `useSaveFollowupStep`, com o anexo no bucket ou no link).
 */
function EtapaDialog({ linha, onOpenChange, aoSalvar }: {
  linha: LinhaDaEtapa | null;
  onOpenChange: (aberto: boolean) => void;
  aoSalvar: (id: string) => void;
}) {
  const saveStep = useSaveFollowupStep();
  const uploadMedia = useUploadFollowupMedia();
  const fileRef = useRef<HTMLInputElement>(null);
  const step = linha?.step ?? null;
  const index = linha?.indice ?? 0;

  const [delay, setDelay] = useState("");
  const [template, setTemplate] = useState("");
  // Anexo (Parte 10): tipo + arquivo do bucket OU link externo.
  const [mediaType, setMediaType] = useState<string>(SEM_ANEXO);
  const [mediaUrl, setMediaUrl] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [erroDoAnexo, setErroDoAnexo] = useState<string | undefined>();

  useEffect(() => {
    if (!step) return;
    setDelay(String(step.delay_hours));
    setTemplate(step.message_template);
    setMediaType(step.media_type ?? SEM_ANEXO);
    setMediaUrl(step.media_url ?? "");
    setPendingFile(null);
    setErroDoAnexo(undefined);
    // Só o id: a recarga da lista no meio da edição não apaga o que está sendo digitado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.id]);

  const save = async () => {
    if (!step) return;
    if (!template.trim()) {
      toast.error("Escreva a mensagem da etapa.");
      return;
    }
    try {
      let media: FollowupStepMedia;
      if (mediaType === SEM_ANEXO) {
        media = { media_type: null, media_path: null, media_url: null, media_filename: null };
      } else if (pendingFile) {
        const path = await uploadMedia.mutateAsync({ stepId: step.id, file: pendingFile });
        media = {
          media_type: mediaType as FollowupStepMedia["media_type"],
          media_path: path,
          media_url: null,
          media_filename: pendingFile.name,
        };
      } else if (mediaUrl.trim()) {
        media = {
          media_type: mediaType as FollowupStepMedia["media_type"],
          media_path: null,
          media_url: mediaUrl.trim(),
          media_filename: mediaUrl.trim().split("/").pop() ?? null,
        };
      } else if (step.media_path) {
        // Tipo mantido, arquivo já enviado antes: preserva.
        media = {
          media_type: mediaType as FollowupStepMedia["media_type"],
          media_path: step.media_path,
          media_url: null,
          media_filename: step.media_filename,
        };
      } else {
        setErroDoAnexo("Escolha um arquivo ou informe o link do anexo.");
        return;
      }

      await saveStep.mutateAsync({
        id: step.id,
        delay_hours: Math.max(0, Number(delay) || 0),
        message_template: template.trim(),
        order: step.order,
        ...media,
      });
      // Sem aviso de sucesso: a linha mostra o que mudou e brilha.
      aoSalvar(step.id);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    }
  };

  const acceptDoTipo = MEDIA_TYPES.find((t) => t.value === mediaType)?.accept;
  const anexoAtual = !step
    ? null
    : pendingFile
      ? `${pendingFile.name} (${formatSize(pendingFile.size)})`
      : mediaType !== SEM_ANEXO && step.media_type === mediaType && (step.media_filename || step.media_url)
        ? step.media_filename ?? step.media_url
        : null;
  const ocupado = saveStep.isPending || uploadMedia.isPending;

  return (
    <Dialog open={!!step} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" data-testid="followup-etapa-dialog">
        <DialogHeader>
          <DialogTitle>{`${index + 1}ª etapa do follow-up`}</DialogTitle>
          <DialogDescription>A mensagem sai sozinha para a conversa que ficou sem resposta.</DialogDescription>
        </DialogHeader>
        {step ? (
          <div className={s.pilha}>
            <Campo
              id={`delay-${step.id}`}
              rotulo="Enviar após (horas)"
              type="number"
              min="0"
              inputMode="numeric"
              largura="curta"
              value={delay}
              onChange={(e) => setDelay(e.target.value)}
            />
            {/* Mesmo componente da mensagem agendada: variáveis clicáveis e prévia.
                Antes as variáveis eram só uma linha de código no rodapé da tela, longe
                do campo, e erro de digitação virava "Olá ," no WhatsApp do cliente. */}
            <CampoComVariaveis
              id={`followup-msg-${step.id}`}
              label="Mensagem"
              value={template}
              onChange={setTemplate}
              variaveis={VARIAVEIS_FOLLOWUP}
              valores={VALORES_EXEMPLO}
              rows={3}
              placeholder="Olá {{nome}}, ainda posso te ajudar?"
              testId={`followup-template-${step.id}`}
            />

            {/* Anexo opcional (Parte 10): a mensagem sai com a mídia junto. */}
            <div className={s.anexo}>
              <CampoDeEscolha id={`media-type-${step.id}`} rotulo="Anexo" largura="media">
                <Select
                  value={mediaType}
                  onValueChange={(v) => {
                    setMediaType(v);
                    setPendingFile(null);
                    setErroDoAnexo(undefined);
                    if (v === SEM_ANEXO) setMediaUrl("");
                  }}
                >
                  <SelectTrigger
                    id={`media-type-${step.id}`}
                    className={classesCampo.gatilho}
                    data-testid={`followup-media-type-${index}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SEM_ANEXO}>Nenhum</SelectItem>
                    {MEDIA_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CampoDeEscolha>
              {mediaType !== SEM_ANEXO && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={acceptDoTipo}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) {
                        setPendingFile(f);
                        setMediaUrl("");
                        setErroDoAnexo(undefined);
                      }
                    }}
                  />
                  <Botao
                    variante="contorno"
                    icone={<Paperclip size={18} strokeWidth={1.5} />}
                    onClick={() => fileRef.current?.click()}
                  >
                    Escolher arquivo
                  </Botao>
                </>
              )}
            </div>
            {mediaType !== SEM_ANEXO && (
              <Campo
                id={`media-url-${step.id}`}
                rotulo="Ou o link do arquivo"
                type="url"
                placeholder="https://"
                value={mediaUrl}
                erro={erroDoAnexo}
                onChange={(e) => {
                  setMediaUrl(e.target.value);
                  setPendingFile(null);
                  setErroDoAnexo(undefined);
                }}
              />
            )}

            {anexoAtual && (
              <p className={s.anexoAtual} data-testid={`followup-media-preview-${index}`}>
                <Paperclip size={16} strokeWidth={1.5} aria-hidden="true" />
                <span className={s.anexoNome}>{anexoAtual}</span>
                {pendingFile && (
                  <BotaoIcone
                    rotulo="Descartar arquivo escolhido"
                    variante="discreto"
                    tamanho="compacto"
                    icone={<X size={16} strokeWidth={1.5} />}
                    onClick={() => setPendingFile(null)}
                  />
                )}
              </p>
            )}
          </div>
        ) : null}
        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={() => onOpenChange(false)}>Cancelar</Botao>
          <Botao onClick={save} carregando={ocupado} data-testid="followup-etapa-salvar">
            {uploadMedia.isPending ? "Enviando anexo…" : "Salvar etapa"}
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** As etapas do follow-up na lista; cada uma abre na janela, e remover pede confirmação (INT-18). */
function EtapasDoFollowup() {
  const { data: steps, isLoading, error, refetch } = useFollowupSteps();
  // Sem ler as etapas, a lista diria "Nenhuma etapa ainda", e a "Nova etapa" nasceria com a
  // ordem 0, por cima da primeira. Na falha, só o erro e o tentar de novo.
  const falhou = !!error && !steps;
  const saveStep = useSaveFollowupStep();
  const deleteStep = useDeleteFollowupStep();

  const [editando, setEditando] = useState<LinhaDaEtapa | null>(null);
  const [removendo, setRemovendo] = useState<LinhaDaEtapa | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);
  // As etapas de antes do "Nova etapa": a que aparecer fora delas é a nova, e abre na janela.
  const [antesDaNova, setAntesDaNova] = useState<Set<string> | null>(null);

  const linhas: LinhaDaEtapa[] = (steps ?? []).map((step, indice) => ({ step, indice }));

  useEffect(() => {
    if (!antesDaNova || !steps) return;
    const indice = steps.findIndex((st) => !antesDaNova.has(st.id));
    if (indice < 0) return;
    setAntesDaNova(null);
    setDestaque(steps[indice].id);
    setEditando({ step: steps[indice], indice });
  }, [antesDaNova, steps]);

  useEffect(() => {
    if (!destaque) return;
    const relogio = window.setTimeout(() => setDestaque(null), DURACAO_DO_DESTAQUE);
    return () => window.clearTimeout(relogio);
  }, [destaque]);

  // Grava como antes (a etapa nasce com 24 horas e sem mensagem) e já abre a janela dela.
  const addStep = async () => {
    const antes = new Set((steps ?? []).map((st) => st.id));
    try {
      await saveStep.mutateAsync({
        delay_hours: 24,
        message_template: "",
        order: (steps?.length ?? 0),
      });
      setAntesDaNova(antes);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível adicionar a etapa.");
    }
  };

  // Sem aviso de sucesso: a linha some. Na falha, a pergunta fica aberta.
  const remover = async () => {
    if (!removendo) return;
    try {
      await deleteStep.mutateAsync(removendo.step.id);
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "Não foi possível remover a etapa. Tente de novo.");
      throw error;
    }
  };

  const colunas: ColunaDaTabela<LinhaDaEtapa>[] = [
    { id: "etapa", titulo: "Etapa", celula: (l) => `${l.indice + 1}ª` },
    { id: "quando", titulo: "Quando sai", celula: (l) => quandoSai(l.step) },
    {
      id: "mensagem",
      titulo: "Mensagem",
      principal: true,
      celula: (l) =>
        l.step.message_template.trim() ? (
          <span className={s.celulaDupla}>
            <span className={s.celulaTitulo}>{l.step.message_template}</span>
          </span>
        ) : (
          <Estado tom="atencao" rotulo="Sem mensagem ainda" />
        ),
    },
    {
      id: "anexo",
      titulo: "Anexo",
      esconderAbaixoDe: 1280,
      celula: (l) => <span className={s.celulaApoio}>{nomeDoAnexo(l.step) ?? "Nenhum"}</span>,
    },
  ];

  return (
    <section className={s.secaoDeLista} aria-labelledby="followup-etapas-titulo" data-testid="followup-etapas">
      <CartaoTopo
        id="followup-etapas-titulo"
        titulo="Etapas do follow-up"
        apoio="Cada etapa é uma mensagem. Elas saem em ordem, enquanto a conversa segue sem resposta."
        acao={
          falhou ? null : (
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<Plus size={18} strokeWidth={1.5} />}
              onClick={addStep}
              carregando={saveStep.isPending}
              data-testid="followup-nova-etapa"
            >
              Nova etapa
            </Botao>
          )
        }
      />
      {falhou ? (
        <ErroDeLeitura titulo="Não foi possível carregar as etapas" erro={error} aoTentar={() => refetch()} />
      ) : (
        <Tabela<LinhaDaEtapa>
          rotulo="Etapas do follow-up"
          linhas={linhas}
          chave={(l) => l.step.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          aoAbrir={setEditando}
          vazio={
            <EstadoVazio
              forma="tabela"
              nivelTitulo={3}
              oQueFalta="Nenhuma etapa ainda"
              porQueImporta="Comece do zero em Nova etapa ou use uma régua pronta da Biblioteca."
              acao={<LinkBiblioteca categoria="followup" rotulo="Ver réguas prontas" />}
            />
          }
          acoes={(l) => (
            <MenuDaLinha rotulo={`Ações da ${l.indice + 1}ª etapa`} testId="followup-etapa-acoes">
              <DropdownMenuItem onSelect={() => setEditando(l)} data-testid="followup-etapa-editar">
                <Pencil className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Editar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setRemovendo(l)} data-testid="followup-etapa-remover">
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} aria-hidden="true" />
                Remover etapa
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{
            titulo: (l) => `${l.indice + 1}ª etapa · ${quandoSai(l.step).toLowerCase()}`,
            detalhe: (l) => l.step.message_template.trim() || "Sem mensagem ainda",
          }}
          atributosDaLinha={() => ({ "data-testid": "followup-etapa" })}
        />
      )}

      <EtapaDialog linha={editando} onOpenChange={(aberto) => !aberto && setEditando(null)} aoSalvar={setDestaque} />
      <Confirmar
        aberto={!!removendo}
        titulo="Remover esta etapa?"
        descricao={
          removendo
            ? `A ${removendo.indice + 1}ª mensagem deixa de sair para as conversas no follow-up. As outras etapas seguem.`
            : null
        }
        acao="Remover etapa"
        aoConfirmar={remover}
        aoFechar={() => setRemovendo(null)}
        testId="followup-remover-confirmar"
      />
    </section>
  );
}

/**
 * Configurações > Automações > Cadências > Follow-up de WhatsApp: ligar e o limite de
 * tentativas, as etapas (as mensagens) e as conversas que estão nele agora.
 */
export default function FollowupSettings() {
  const { data: config, isLoading, error: erroDaConfig, refetch: lerConfigDeNovo } = useFollowupConfig();
  // Sem ler a configuração, o formulário mostraria os valores padrão, e mexer nele gravaria
  // o padrão por cima da configuração real. Na falha, o formulário não aparece.
  const configFalhou = !!erroDaConfig && config === undefined;
  const upsert = useUpsertFollowupConfig();

  const [form, setForm] = useState({ is_active: false, max_attempts: 3, on_limit_reached: "mark_inactive" });

  useEffect(() => {
    if (!config) return;
    setForm({
      is_active: config.is_active,
      max_attempts: config.max_attempts ?? 3,
      on_limit_reached: config.on_limit_reached ?? "mark_inactive",
    });
  }, [config]);

  // Grava na hora, como antes: o interruptor e a escolha mostram o que foi gravado.
  const saveConfig = async (patch: Partial<typeof form>) => {
    const next = { ...form, ...patch };
    setForm(next);
    try {
      await upsert.mutateAsync(next);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    }
  };

  return (
    <div className={s.secoes}>
      <Cartao ariaLabelledby="followup-titulo" data-testid="followup-config">
        <CartaoTopo
          id="followup-titulo"
          titulo="Follow-up de WhatsApp"
          apoio="Mensagens automáticas para retomar as conversas de WhatsApp sem resposta."
        />
        {isLoading ? (
          <div className={s.pilha} role="status" aria-label="Carregando o follow-up">
            <Esqueleto forma="bloco" altura={44} />
            <Esqueleto forma="bloco" altura={72} />
          </div>
        ) : configFalhou ? (
          <ErroDeLeitura
            titulo="Não foi possível carregar a configuração do follow-up"
            erro={erroDaConfig}
            aoTentar={() => lerConfigDeNovo()}
          />
        ) : (
          <>
            <Interruptor
              id="followup-ativo"
              rotulo="Ativar o follow-up automático"
              dica="Com ele ligado, as etapas abaixo saem sozinhas."
              ligado={form.is_active}
              aoMudar={(v) => saveConfig({ is_active: v })}
              testId="followup-ativo"
            />
            <div className={s.grade} data-colunas="2">
              <Campo
                id="max_attempts"
                rotulo="Número máximo de tentativas"
                type="number"
                min="1"
                inputMode="numeric"
                value={form.max_attempts}
                onChange={(e) => setForm({ ...form, max_attempts: Number(e.target.value) })}
                onBlur={() => saveConfig({})}
              />
              <CampoDeEscolha id="on_limit" rotulo="Ao atingir o limite">
                <Select value={form.on_limit_reached} onValueChange={(v) => saveConfig({ on_limit_reached: v })}>
                  <SelectTrigger id="on_limit" className={classesCampo.gatilho} data-testid="followup-on-limit">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ON_LIMIT_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CampoDeEscolha>
            </div>
          </>
        )}
      </Cartao>

      <EtapasDoFollowup />

      {/* Reorganização de 2026-07-31: a tela de uso (/followup) mora aqui, embaixo da
          configuração: o que a régua está fazendo agora. */}
      <FollowupExecucoes />
    </div>
  );
}
