import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { LinkBiblioteca } from "@/components/library/LinkBiblioteca";
import { MelhorarComIA } from "@/components/ai/MelhorarComIA";
import { ArrowRight, Sparkles } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useWhatsAppSetup } from "@/hooks/useWhatsAppConfig";
import { podeIniciarConversa } from "@/hooks/useChannelAccounts";
import { useMessageTemplates } from "@/hooks/useMessageTemplates";
import {
  AreaTexto, Aviso, Botao, BotaoLink, Campo, Cartao, CartaoTopo, Esqueleto, Estado, EstadoVazio, Segmentado, Tabela,
  type ColunaDaTabela,
} from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Slider } from "@/components/ui/slider";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { KnowledgePanel } from "@/components/settings/ai/KnowledgePanel";
import { SourceProfilesPanel } from "@/components/settings/ai/SourceProfilesPanel";
import { BuscaPanel, DocumentosPanel, PendenciasPanel } from "@/components/settings/ai/ConhecimentoPanel";
import { FatosDaAssistente, LeitorDoFatoSugerido, type SugestaoDeFato } from "@/components/settings/ai/FatosDaAssistente";
import { AnalysisSettingsPanel } from "@/components/settings/ai/AnalysisSettingsPanel";
import { VoicePicker } from "@/components/settings/VoicePicker";
import { PromptVersionsPanel } from "@/components/settings/ai/PromptVersionsPanel";
import { AplicarNoCampo } from "@/components/settings/ai/AplicarNoCampo";
import { CampoDeEscolha, LinhaDoInterruptor } from "@/components/settings/ai/pecas";
import { s } from "@/components/settings/ai/estilos";
import { useShowDaAssistente } from "@/components/assistente/AssistenteContext";
import { useAplicarProposta, useDescartarProposta, useProposta } from "@/hooks/usePropostaAssistente";
import { ALVOS, type Passo } from "@/lib/assistente/roteiro";
import { passoAtual, type ControleDoShow, type ShowEmCurso } from "@/lib/assistente/show";
import { useActiveProducts, type Product } from "@/hooks/useProducts";
import { useStages } from "@/hooks/useDeals";
import {
  WEEK_DAYS, useAIConfig, useDeleteFAQ, useDeleteObjection, useFAQs, useImportFAQs,
  useImportObjections, useObjections, useSaveFAQ, useSaveObjection, useUpsertAIConfig,
  type HumanTriggerRules, type PurchaseIntentRules, type WorkingHours,
  type FunnelActions, type OutreachConfig, FUNNEL_ACTIONS_PADRAO, OUTREACH_PADRAO,
} from "@/hooks/useAIConfig";
import { useGenerateSystemPrompt } from "@/hooks/useGenerateSystemPrompt";
import { BRAND_TONES, useOrganization, useUpdateOrganization } from "@/hooks/useSetup";
import { useOrgApiKey } from "@/hooks/useOrgApiKey";
import { formatCurrency } from "@/lib/format";
import { horarioParaTela, horarioPadrao as defaultWorkingHours } from "@/lib/horarioAtendimento";

/** As abas da IA, com o valor de `?aba=` de hoje (links da Ajuda, do onboarding e do assistente). */
const ABAS_IA = ["personality", "behavior", "knowledge", "origens", "analises", "versions"] as const;
type AbaIa = (typeof ABAS_IA)[number];
const OPCOES_DAS_ABAS: readonly { valor: AbaIa; rotulo: string; testId: string; alvo?: string }[] = [
  { valor: "personality", rotulo: "Personalidade", testId: "ai-tab-personality", alvo: ALVOS.abaPersonalidade },
  { valor: "behavior", rotulo: "Comportamento", testId: "ai-tab-behavior" },
  { valor: "knowledge", rotulo: "Conhecimento", testId: "ai-tab-knowledge", alvo: ALVOS.abaConhecimento },
  { valor: "origens", rotulo: "Por origem", testId: "ai-tab-origens" },
  { valor: "analises", rotulo: "Análises", testId: "ai-tab-analises" },
  { valor: "versions", rotulo: "Versões", testId: "ai-tab-versions", alvo: ALVOS.abaVersoes },
];

/** As sub-abas do Conhecimento, com o valor de `?sub=` (vale junto de `?aba=knowledge`). */
const SUB_ABAS_DO_CONHECIMENTO = ["fatos", "documentos", "faqs", "objections", "pendencias", "busca", "products"] as const;
type SubAba = (typeof SUB_ABAS_DO_CONHECIMENTO)[number];
const OPCOES_DO_CONHECIMENTO: readonly { valor: SubAba; rotulo: string; testId: string; alvo?: string }[] = [
  { valor: "fatos", rotulo: "Fatos", testId: "knowledge-tab-fatos", alvo: ALVOS.subAbaFatos },
  { valor: "documentos", rotulo: "Documentos", testId: "knowledge-tab-documentos" },
  { valor: "faqs", rotulo: "Perguntas frequentes", testId: "knowledge-tab-faqs" },
  { valor: "objections", rotulo: "Objeções", testId: "knowledge-tab-objections" },
  { valor: "pendencias", rotulo: "Pendências", testId: "knowledge-tab-pendencias" },
  { valor: "busca", rotulo: "Testar busca", testId: "knowledge-tab-busca" },
  { valor: "products", rotulo: "Produtos/Serviços", testId: "knowledge-tab-products" },
];

const ehAba = (v: string | null): v is AbaIa => (ABAS_IA as readonly string[]).includes(v ?? "");
const ehSubAba = (v: string | null): v is SubAba => (SUB_ABAS_DO_CONHECIMENTO as readonly string[]).includes(v ?? "");

/**
 * O banco guarda em milissegundos; a tela mostra segundos (CFG-20), com vírgula. O campo
 * guarda o texto digitado e só converte ao sair dele e ao salvar: converter a cada tecla
 * comia o "1," no meio da digitação e trocava o campo vazio por 0.
 */
const msParaSegundos = (ms: number) => String(ms / 1000).replace(".", ",");
/** "1,5" e "1.5" valem 1500; vazio vale 0; o que não é número de segundos dá null. */
const segundosParaMs = (texto: string): number | null => {
  const limpo = texto.trim().replace(",", ".");
  if (!limpo) return 0;
  const n = Number(limpo);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : null;
};
type CampoDeSegundos = "response_delay_ms" | "cooldown_ms";

/** O show passou do Aplicar: a proposta foi aplicada (descartada, o show teria parado ali). */
function passouDoAplicar(show: ShowEmCurso): boolean {
  const i = (show.roteiro.passos as readonly Passo[]).findIndex((p) => p.tipo === "pararNoAplicar");
  return i >= 0 && show.passo > i;
}

/** O "editada" compara sem o "\r" (o value do campo nunca tem; o banco pode ter). */
const semCR = (t: string) => t.replace(/\r\n/g, "\n");

/**
 * "Aplicar" e "Descartar" do show, logo abaixo do campo do prompt. Separado
 * para os hooks da proposta só montarem durante o show. Quem grava é a RPC da
 * Fase 1; o resultado vai para o show (registrarDecisao).
 */
function AplicarDoShow({ propostaId, valorDoCampo, aviso, travado, controle }: {
  propostaId: string; valorDoCampo: string; aviso: string | null; travado: boolean; controle: ControleDoShow;
}) {
  const { proposta } = useProposta(propostaId);
  const aplicarProposta = useAplicarProposta();
  const descartarProposta = useDescartarProposta();
  const [ocupado, setOcupado] = useState<"aplicar" | "descartar" | null>(null);
  if (!proposta || proposta.conteudo == null) return null;
  // A pessoa mexeu no texto depois que o cursor digitou: vai o texto do campo.
  const editada = semCR(valorDoCampo) !== semCR(proposta.conteudo);
  const aplicar = async () => {
    if (ocupado || travado) return;
    setOcupado("aplicar");
    try {
      const r = await aplicarProposta.mutateAsync(editada ? { id: propostaId, prompt: valorDoCampo } : { id: propostaId });
      controle.registrarDecisao(propostaId, r, "aplicar");
    } catch {
      toast.error("Não consegui aplicar agora. Confira a internet e tente de novo.");
    } finally {
      setOcupado(null);
    }
  };
  const descartar = async () => {
    if (ocupado || travado) return;
    setOcupado("descartar");
    try {
      controle.registrarDecisao(propostaId, await descartarProposta.mutateAsync({ id: propostaId }), "descartar");
    } catch {
      toast.error("Não consegui descartar agora. Confira a internet e tente de novo.");
    } finally {
      setOcupado(null);
    }
  };
  return (
    <AplicarNoCampo
      proposta={proposta} editada={editada} ocupado={ocupado} aviso={aviso} travado={travado}
      aplicar={() => void aplicar()} descartar={() => void descartar()}
    />
  );
}

/** Conhecimento › Produtos e serviços: o que a IA já sabe do catálogo (só leitura). */
function ProdutosDaIA({ produtos }: { produtos: Product[] }) {
  const colunas: ColunaDaTabela<Product>[] = [
    {
      id: "item",
      titulo: "Item",
      celula: (p) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{p.name}</span>
          {p.description ? <span className={s.celulaApoio}>{p.description}</span> : null}
        </span>
      ),
    },
    { id: "preco", titulo: "Preço", numero: true, celula: (p) => formatCurrency(p.price, p.currency) },
  ];
  return (
    <section className={s.secaoDeLista} aria-labelledby="produtos-ia-titulo">
      <CartaoTopo
        id="produtos-ia-titulo"
        titulo="Produtos e serviços"
        apoio="Os itens ativos de Produtos e serviços chegam sozinhos aqui, e a IA já usa."
        acao={<BotaoLink to="/products" variante="contorno" tamanho="compacto" iconeDepois={<ArrowRight size={18} strokeWidth={1.5} />}>Abrir Produtos e serviços</BotaoLink>}
      />
      <Tabela<Product>
        rotulo="Produtos e serviços"
        linhas={produtos}
        chave={(p) => p.id}
        colunas={colunas}
        vazio={
          <EstadoVazio
            forma="tabela"
            oQueFalta="Nenhum item ativo"
            porQueImporta="Cadastre os produtos e serviços para a IA falar de preço e do que a empresa vende."
            acao={<BotaoLink to="/products">Cadastrar um item</BotaoLink>}
            nivelTitulo={3}
          />
        }
        celular={{ titulo: (p) => p.name, detalhe: (p) => p.description ?? "", lado: (p) => formatCurrency(p.price, p.currency) }}
        testId="ai-produtos"
      />
    </section>
  );
}

export default function AISettings() {
  // `?aba=knowledge` abre direto na aba (links do onboarding e da Ajuda); `&sub=faqs`, na sub-aba do Conhecimento.
  const [params] = useSearchParams();
  const abaDaUrl = ehAba(params.get("aba")) ? (params.get("aba") as AbaIa) : null;
  const subDaUrl = abaDaUrl === "knowledge" && ehSubAba(params.get("sub")) ? (params.get("sub") as SubAba) : null;
  const { key: chaveDaNavegacao } = useLocation();
  // Abas controladas: o fato da assistente e os links com `?aba=` trocam a aba
  // mesmo com a tela já aberta em outra.
  const [aba, setAba] = useState<AbaIa>(abaDaUrl ?? "personality");
  const [subAbaConhecimento, setSubAbaConhecimento] = useState<SubAba>(subDaUrl ?? "fatos");
  // O fato sugerido pela assistente (do state da navegação, nunca da URL).
  const [fatoSugerido, setFatoSugerido] = useState<SugestaoDeFato | null>(null);
  useEffect(() => {
    // A cada navegação (a chave muda até para a mesma URL): clicar numa aba
    // não muda a URL, então não volta para a da URL.
    if (abaDaUrl) setAba(abaDaUrl);
    if (subDaUrl) setSubAbaConhecimento(subDaUrl);
  }, [chaveDaNavegacao, abaDaUrl, subDaUrl]);
  const receberFato = useCallback((sugestao: SugestaoDeFato) => {
    setFatoSugerido(sugestao);
    setAba("knowledge");
    setSubAbaConhecimento("fatos");
  }, []);

  // O show do cursor da assistente (só administrador).
  const { show, controleDoShow } = useShowDaAssistente();
  // Fato: o clique do cursor não leva o state da navegação. Com o show do fato
  // em curso, o formulário abre preenchido pelo mesmo receptor, uma vez por show.
  const fatoDoShow = show?.roteiro.caminho === "fato" ? show.roteiro.fato : null;
  const idDoShowDoFato = fatoDoShow ? show?.id ?? null : null;
  const fatoRecebido = useRef<string | null>(null);
  useEffect(() => {
    if (!idDoShowDoFato || !fatoDoShow || fatoRecebido.current === idDoShowDoFato) return;
    fatoRecebido.current = idDoShowDoFato;
    receberFato({ fato: fatoDoShow, chave: idDoShowDoFato });
  }, [idDoShowDoFato, fatoDoShow, receberFato]);
  // O Aplicar do campo aparece quando o cursor chega ao passo dele: antes disso, o texto está pela metade.
  const propostaNoAplicar = show && (show.roteiro.caminho === "ajuste" || show.roteiro.caminho === "revisao")
    && passoAtual(show)?.tipo === "pararNoAplicar" ? show.roteiro.propostaId : null;
  const { data: config, isLoading } = useAIConfig();
  const upsert = useUpsertAIConfig();
  const configRef = useRef(config);
  configRef.current = config;
  // O show de ajuste ou revisão que acabou sem aplicar: o prompt volta ao que estava no
  // campo quando o show começou (o salvo, ou o rascunho que a pessoa ainda não salvou).
  // O executor devolve o campo pelo DOM, mas o campo pode ter saído da tela (outra aba),
  // e o texto pela metade ficaria no form, pronto para ir no próximo Salvar.
  const showDoCampo = show && (show.roteiro.caminho === "ajuste" || show.roteiro.caminho === "revisao") ? show : null;
  const idDoShowDoCampo = showDoCampo?.id ?? null;
  const aplicadaNoShow = !!showDoCampo && passouDoAplicar(showDoCampo);
  const ultimoShowDoCampo = useRef<{ id: string; aplicada: boolean; prompt: string } | null>(null);
  // O form é declarado mais abaixo; o efeito lê o valor da hora por aqui.
  const promptNoForm = useRef<string | null>(null);
  useEffect(() => {
    const antes = ultimoShowDoCampo.current;
    if (antes && antes.id !== idDoShowDoCampo && !antes.aplicada) {
      const voltar = antes.prompt;
      setForm((f) => (f.system_prompt === voltar ? f : { ...f, system_prompt: voltar }));
    }
    // Guardado quando o show do campo aparece, antes de o cursor digitar.
    const prompt = antes?.id === idDoShowDoCampo && antes
      ? antes.prompt
      : promptNoForm.current ?? configRef.current?.system_prompt ?? "";
    ultimoShowDoCampo.current = idDoShowDoCampo
      ? { id: idDoShowDoCampo, aplicada: (antes?.id === idDoShowDoCampo && antes.aplicada) || aplicadaNoShow, prompt }
      : null;
  }, [idDoShowDoCampo, aplicadaNoShow]);
  const [alternando, setAlternando] = useState(false);
  const gerar = useGenerateSystemPrompt();
  const [regenerando, setRegenerando] = useState(false);
  // A pergunta antes de trocar o prompt da tela pelo gerado.
  const [confirmandoGerar, setConfirmandoGerar] = useState(false);
  // Voz da agente: a chave do ElevenLabs é da organização (Vault). Aqui só se
  // sabe SE existe: o valor nunca volta para a tela.
  const { data: chaveElevenLabs } = useOrgApiKey("elevenlabs");

  // Contexto da marca: MESMOS registros de organizations que o onboarding
  // (etapa Público) grava; fonte única, não cópia. Salvos junto com o botão
  // principal desta tela.
  const { data: org } = useOrganization();
  const salvarOrg = useUpdateOrganization();
  const [marca, setMarca] = useState({
    brand_tone: "profissional",
    ai_prohibitions: "",
    good_response_example: "",
  });

  useEffect(() => {
    if (!org) return;
    setMarca({
      brand_tone: org.brand_tone ?? "profissional",
      ai_prohibitions: org.ai_prohibitions ?? "",
      good_response_example: org.good_response_example ?? "",
    });
    setCarregouMarca((n) => n + 1);
  }, [org]);

  /**
   * Regenera o prompt a partir do contexto atual da organização.
   *
   * Só substitui o campo em tela: quem grava é o Salvar, que já versiona. Assim
   * o usuário compara antes de assumir, e desistir é sair sem salvar.
   */
  const gerarPrompt = async () => {
    setConfirmandoGerar(false);
    setRegenerando(true);
    try {
      const r = await gerar.mutateAsync(form.agent_name || undefined);
      setForm((f) => ({ ...f, system_prompt: r.system_prompt }));
      // Fica: o texto mudou na tela, mas ainda não foi gravado.
      toast.success("Prompt gerado. Revise e salve para criar a versão nova.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o prompt.");
    } finally {
      setRegenerando(false);
    }
  };
  // Com texto no campo, pergunta antes: o texto da tela seria trocado.
  const pedirPrompt = () => {
    if (form.system_prompt.trim()) setConfirmandoGerar(true);
    else void gerarPrompt();
  };

  const { data: faqs, isLoading: loadingFaqs } = useFAQs();
  const { data: objections, isLoading: loadingObjections } = useObjections();
  const { data: products } = useActiveProducts();
  const saveFAQ = useSaveFAQ();
  const deleteFAQ = useDeleteFAQ();
  const importFAQs = useImportFAQs();
  const saveObjection = useSaveObjection();
  const deleteObjection = useDeleteObjection();
  const importObjections = useImportObjections();

  const [form, setForm] = useState({
    is_active: true,
    agent_name: "",
    agent_tone: "",
    agent_objective: "",
    system_prompt: "",
    fallback_message: "",
    context_window_size: 20,
    response_delay_ms: 0,
    cooldown_ms: 3000,
    max_ai_turns_before_human: 0,
    voice_enabled: false,
    voice_id: "",
    voice_response_mode: "reply_to_audio",
  });
  promptNoForm.current = form.system_prompt;
  // O texto dos campos em segundos, como a pessoa digitou (convertido ao sair e ao salvar).
  const [segundos, setSegundos] = useState<Record<CampoDeSegundos, string>>({ response_delay_ms: "0", cooldown_ms: "3" });
  /** O valor em ms do campo: o texto, se é um número de segundos; senão, o que já valia. */
  const msDoCampo = (campo: CampoDeSegundos) => segundosParaMs(segundos[campo]) ?? form[campo];
  const sairDoCampoDeSegundos = (campo: CampoDeSegundos) => {
    const ms = msDoCampo(campo);
    setForm((f) => ({ ...f, [campo]: ms }));
    setSegundos((t) => ({ ...t, [campo]: msParaSegundos(ms) }));
  };
  const [workingHours, setWorkingHours] = useState<WorkingHours>(defaultWorkingHours());
  const [triggers, setTriggers] = useState<HumanTriggerRules>({ keywords: [], negative_sentiment: false });
  const [keywordsText, setKeywordsText] = useState("");
  const [intent, setIntent] = useState<PurchaseIntentRules>({
    keywords: [],
    notify: true,
    move_to_stage_id: null,
    take_over: false,
  });
  const [intentKeywordsText, setIntentKeywordsText] = useState("");
  const [funnel, setFunnel] = useState<FunnelActions>(FUNNEL_ACTIONS_PADRAO);
  const [outreach, setOutreach] = useState<OutreachConfig>(OUTREACH_PADRAO);
  const { data: stages } = useStages();
  // Canal conectado decide o que a abordagem ativa pode mandar: texto da IA
  // (Evolution, com risco de bloqueio) ou modelo aprovado (Meta e Zernio).
  const { data: canalSetup } = useWhatsAppSetup();
  const canal = { provider: canalSetup?.configured ? canalSetup.provider : null };
  const templateProvider = !!canalSetup?.temProvedorOficial;
  // Número conectado, mas todos só respondem: a abordagem ativa recusaria.
  const semNumeroQueProspecta = !!canalSetup?.configured && !(canalSetup.contasAtivas ?? []).some(podeIniciarConversa);
  const { data: templatesData, isLoading: carregandoTemplates } = useMessageTemplates(templateProvider);
  const templatesAprovados = (templatesData?.templates ?? []).filter((t) => t.status === "APPROVED");
  const templateEscolhido = templatesAprovados.find((t) => t.name === outreach.template_name) ?? null;

  // O que o "Salvar configuração" grava, como está na tela, e como estava ao carregar ou
  // salvar: diferente, há mudança sem salvar em Personalidade ou Comportamento, e o botão
  // aparece também nas outras abas. O liga e desliga grava sozinho e fica de fora.
  const retratoDaConfig = JSON.stringify([
    { ...form, is_active: null }, segundos, workingHours, triggers, keywordsText, intent, intentKeywordsText, funnel, outreach,
  ]);
  const retratoDaMarca = JSON.stringify(marca);
  const retratos = useRef({ config: retratoDaConfig, marca: retratoDaMarca });
  retratos.current = { config: retratoDaConfig, marca: retratoDaMarca };
  const [carregouConfig, setCarregouConfig] = useState(0);
  const [carregouMarca, setCarregouMarca] = useState(0);
  const [salvo, setSalvo] = useState<{ config: string; marca: string } | null>(null);
  // Um render depois de carregar: aí o estado já é o que veio do banco.
  useEffect(() => {
    setSalvo((v) => ({ marca: v?.marca ?? retratos.current.marca, config: retratos.current.config }));
  }, [carregouConfig]);
  useEffect(() => {
    setSalvo((v) => ({ config: v?.config ?? retratos.current.config, marca: retratos.current.marca }));
  }, [carregouMarca]);
  const haMudancaSemSalvar = !!salvo && (salvo.config !== retratoDaConfig || salvo.marca !== retratoDaMarca);

  useEffect(() => {
    if (!config) return;
    setForm({
      is_active: config.is_active,
      agent_name: config.agent_name ?? "",
      agent_tone: config.agent_tone ?? "",
      agent_objective: config.agent_objective ?? "",
      system_prompt: config.system_prompt ?? "",
      fallback_message: config.fallback_message ?? "",
      context_window_size: config.context_window_size ?? 20,
      response_delay_ms: config.response_delay_ms ?? 0,
      cooldown_ms: config.cooldown_ms ?? 3000,
      max_ai_turns_before_human: config.max_ai_turns_before_human ?? 0,
      voice_enabled: config.voice_enabled ?? false,
      voice_id: config.voice_id ?? "",
      voice_response_mode: config.voice_response_mode ?? "reply_to_audio",
    });
    setSegundos({
      response_delay_ms: msParaSegundos(config.response_delay_ms ?? 0),
      cooldown_ms: msParaSegundos(config.cooldown_ms ?? 3000),
    });
    setWorkingHours(horarioParaTela(config.working_hours));
    const tr = (config.human_trigger_rules ?? {}) as unknown as Partial<HumanTriggerRules>;
    setTriggers({ keywords: tr.keywords ?? [], negative_sentiment: tr.negative_sentiment ?? false });
    setKeywordsText((tr.keywords ?? []).join(", "));
    const pi = tr.purchase_intent;
    setIntent({
      keywords: pi?.keywords ?? [],
      notify: pi?.notify ?? true,
      move_to_stage_id: pi?.move_to_stage_id ?? null,
      take_over: pi?.take_over ?? false,
    });
    setIntentKeywordsText((pi?.keywords ?? []).join(", "));
    const fa = (config.funnel_actions ?? {}) as unknown as Partial<FunnelActions>;
    setFunnel({
      enabled: fa.enabled ?? true,
      mode: fa.mode === "suggest" ? "suggest" : "auto",
      allowed_stage_ids: fa.allowed_stage_ids ?? [],
    });
    const oc = (config.outreach ?? {}) as unknown as Partial<OutreachConfig>;
    setOutreach({
      instruction: oc.instruction ?? "",
      template_name: oc.template_name ?? null,
      template_language: oc.template_language ?? "pt_BR",
      template_params: oc.template_params ?? [],
    });
    setCarregouConfig((n) => n + 1);
  }, [config]);

  /**
   * O liga/desliga do atendimento grava sozinho, na hora.
   *
   * Antes ele só mexia no estado local e a gravação dependia do "Salvar
   * configuração" do rodapé, depois de quatro abas e do prompt inteiro. Quem
   * ligava a chave e saía da tela achava que a IA estava atendendo, e ela
   * continuava desligada no banco. Switch é controle de efeito imediato; quando
   * ele decide se a IA responde ou não a clientes reais, essa expectativa não
   * pode ser quebrada.
   */
  const alternarAtendimento = async (ativo: boolean) => {
    const anterior = form.is_active;
    setForm((f) => ({ ...f, is_active: ativo }));
    setAlternando(true);
    try {
      await upsert.mutateAsync({ is_active: ativo });
      toast.success(
        ativo
          ? `Atendimento por IA ativado. ${form.agent_name || "A agente"} passa a responder novas conversas.`
          : "Atendimento por IA desativado. Novas conversas ficam com a equipe.",
      );
    } catch (error) {
      // Sem reverter, a tela mentiria: chave ligada, banco desligado.
      setForm((f) => ({ ...f, is_active: anterior }));
      toast.error(error instanceof Error ? error.message : "Não foi possível alterar o atendimento por IA.");
    } finally {
      setAlternando(false);
    }
  };

  const save = async () => {
    const keywords = keywordsText.split(",").map((k) => k.trim()).filter(Boolean);
    const intentKeywords = intentKeywordsText.split(",").map((k) => k.trim()).filter(Boolean);
    try {
      await upsert.mutateAsync({
        ...form,
        response_delay_ms: msDoCampo("response_delay_ms"),
        cooldown_ms: msDoCampo("cooldown_ms"),
        // Coluna nullable: string vazia viraria um voice_id inválido no TTS.
        voice_id: form.voice_id.trim() || null,
        working_hours: workingHours as never,
        human_trigger_rules: {
          ...triggers,
          keywords,
          purchase_intent: { ...intent, keywords: intentKeywords },
        } as never,
        funnel_actions: funnel as never,
        outreach: {
          ...outreach,
          instruction: outreach.instruction.trim(),
          template_name: outreach.template_name?.trim() || null,
        } as never,
      });
      await salvarOrg.mutateAsync({
        brand_tone: marca.brand_tone,
        ai_prohibitions: marca.ai_prohibitions.trim() || null,
        good_response_example: marca.good_response_example.trim() || null,
      });
      setSalvo({ config: retratoDaConfig, marca: retratoDaMarca });
      // Fica: um formulário que só grava, nada na tela mostra que gravou.
      toast.success("Configuração da IA salva.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    }
  };

  if (isLoading) {
    return (
      <div className={s.secoes}>
        <Esqueleto forma="bloco" altura={160} raio="card" rotulo="Carregando a IA" />
        <Esqueleto forma="bloco" altura={160} raio="card" />
      </div>
    );
  }

  const personalidade = (
    <>
      <Cartao ariaLabelledby="ia-quem-titulo">
        <CartaoTopo id="ia-quem-titulo" titulo="Quem é a agente" apoio="O nome, o jeito de falar e o que ela busca na conversa." />
        <div className={s.grade} data-colunas="2">
          <Campo
            id="agent_name" rotulo="Nome da agente" value={form.agent_name} onChange={(e) => setForm({ ...form, agent_name: e.target.value })}
            placeholder="Sofia" dica="Aparece nas mensagens que a IA manda. Use o que combina com a marca."
          />
          <Campo
            id="agent_tone" rotulo="Tom" value={form.agent_tone} onChange={(e) => setForm({ ...form, agent_tone: e.target.value })}
            placeholder="Cordial e objetivo" dica="Muda o vocabulário, a formalidade e o jeito de perguntar."
          />
          <Campo
            id="agent_objective" rotulo="Objetivo" className={s.inteira} value={form.agent_objective}
            onChange={(e) => setForm({ ...form, agent_objective: e.target.value })}
            placeholder="Qualificar leads e agendar demonstrações" dica="Em uma frase: o que a IA deve conquistar na conversa?"
          />
          <Campo
            id="fallback_message" rotulo="Mensagem ao passar para a equipe" className={s.inteira} value={form.fallback_message}
            onChange={(e) => setForm({ ...form, fallback_message: e.target.value })}
            placeholder="Vou chamar um atendente para te ajudar melhor."
            dica="A IA manda ao cliente quando a conversa vai para uma pessoa da equipe."
          />
        </div>
      </Cartao>

      <Cartao ariaLabelledby="ia-prompt-titulo">
        <CartaoTopo
          id="ia-prompt-titulo"
          titulo="Prompt"
          apoio="As instruções completas da IA. Ao salvar com outro texto, uma versão nova fica guardada em Versões."
          acao={
            <Botao
              variante="contorno" tamanho="compacto" icone={<Sparkles size={16} strokeWidth={1.5} />}
              carregando={regenerando} onClick={pedirPrompt} data-testid="ai-regenerate-prompt"
            >
              Gerar pelo contexto
            </Botao>
          }
        />
        <AreaTexto
          // O campo vazio não encolhe: o field-sizing ignora o rows (IA.module.css, .prompt).
          id="system_prompt" rotulo="Instruções da IA" linhas={10} className={s.prompt} value={form.system_prompt}
          // O updater: o cursor digita a 30 Hz e cada pedaço parte do valor de agora.
          onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, system_prompt: v })); }}
          placeholder="Descreva como a IA deve se comportar, o que pode e o que não pode fazer…"
          dica="Nasce na configuração inicial e pode ser mudado a qualquer hora."
          data-assistente-alvo={ALVOS.campoPrompt}
        />
        {propostaNoAplicar ? (
          <AplicarDoShow
            propostaId={propostaNoAplicar} valorDoCampo={form.system_prompt} aviso={show?.aviso ?? null}
            // O executor entra em "noAplicar" antes de chegar: até lá, os botões ficam desligados.
            travado={show?.fase !== "noAplicar"} controle={controleDoShow}
          />
        ) : null}
      </Cartao>

      {/* Voz da agente: a IA ouve áudios recebidos sempre; aqui se decide se
          ela também responde falando. */}
      <Cartao ariaLabelledby="ia-voz-titulo" id="voz-da-agente">
        <CartaoTopo
          id="ia-voz-titulo"
          titulo="Voz da agente"
          apoio="Os áudios recebidos são sempre transcritos. Ligue para a agente também responder em áudio; se a voz falhar, a resposta vai em texto."
          acao={
            <Switch
              aria-label="Responder em áudio"
              data-testid="ai-voice-enabled"
              checked={form.voice_enabled}
              onCheckedChange={(v) => setForm({ ...form, voice_enabled: v })}
            />
          }
        />
        {form.voice_enabled && (
          <>
            <div className={s.botoes} data-testid="ai-elevenlabs-status">
              <span className={s.rotulo}>Chave do ElevenLabs</span>
              {chaveElevenLabs ? <Estado tom="sucesso" rotulo="Configurada" /> : <Estado tom="atencao" rotulo="Não cadastrada" />}
              <BotaoLink to="/settings/integrations?integration=elevenlabs" variante="contorno" tamanho="compacto">
                {chaveElevenLabs ? "Gerenciar em Integrações" : "Cadastrar em Integrações"}
              </BotaoLink>
            </div>
            <div className={s.campoDeEscolha} role="group" aria-labelledby="ia-voz-escolha">
              <span id="ia-voz-escolha" className={s.rotulo}>Voz da agente</span>
              <VoicePicker
                value={form.voice_id}
                onChange={(voiceId) => setForm({ ...form, voice_id: voiceId })}
                temChave={!!chaveElevenLabs}
              />
            </div>
            <div className={s.grade} data-colunas="2">
              <CampoDeEscolha id="ai-voice-mode" rotulo="Quando responder em áudio">
                <Select value={form.voice_response_mode} onValueChange={(v) => setForm({ ...form, voice_response_mode: v })}>
                  <SelectTrigger id="ai-voice-mode" className={classesCampo.gatilho} data-testid="ai-voice-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="reply_to_audio">Só quando o cliente enviar áudio</SelectItem>
                    <SelectItem value="always">Sempre</SelectItem>
                  </SelectContent>
                </Select>
              </CampoDeEscolha>
            </div>
          </>
        )}
      </Cartao>

      {/* Contexto da marca: os mesmos registros do onboarding (etapa Público). */}
      <Cartao ariaLabelledby="ia-marca-titulo">
        <CartaoTopo
          id="ia-marca-titulo"
          titulo="Contexto da marca"
          apoio="Usado para gerar o prompt. É o mesmo registro da configuração inicial: mudar aqui muda lá também."
        />
        <div className={s.grade} data-colunas="2">
          <CampoDeEscolha id="ai-brand-tone" rotulo="Tom da marca">
            <Select value={marca.brand_tone} onValueChange={(v) => setMarca({ ...marca, brand_tone: v })}>
              <SelectTrigger id="ai-brand-tone" className={classesCampo.gatilho} data-testid="ai-brand-tone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BRAND_TONES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
        </div>
        <div className={s.pilha}>
          <AreaTexto
            id="ai-prohibitions" rotulo="O que a IA nunca deve fazer ou dizer" linhas={3} maxCaracteres={300}
            value={marca.ai_prohibitions} onChange={(e) => setMarca({ ...marca, ai_prohibitions: e.target.value })}
            placeholder="Ex.: Nunca prometer desconto sem aprovação do gerente."
          />
          <div className={s.botoes}>
            <MelhorarComIA
              valor={marca.ai_prohibitions}
              onChange={(t) => setMarca((m) => ({ ...m, ai_prohibitions: t }))}
              contexto="as proibições que a IA deve respeitar ao falar com clientes"
              maxChars={300}
            />
          </div>
        </div>
        <div className={s.pilha}>
          <AreaTexto
            id="ai-good-example" rotulo="Exemplo de resposta ideal" linhas={3} maxCaracteres={500}
            value={marca.good_response_example} onChange={(e) => setMarca({ ...marca, good_response_example: e.target.value })}
            placeholder="Cole uma mensagem que representa bem o tom da empresa."
          />
          <div className={s.botoes}>
            <MelhorarComIA
              valor={marca.good_response_example}
              onChange={(t) => setMarca((m) => ({ ...m, good_response_example: t }))}
              contexto="um exemplo de mensagem que representa bem o tom da empresa"
              maxChars={500}
            />
          </div>
        </div>
      </Cartao>
    </>
  );

  const comportamento = (
    <>
      <Cartao ariaLabelledby="ia-ritmo-titulo">
        <CartaoTopo id="ia-ritmo-titulo" titulo="Ritmo das respostas" apoio="Quanto da conversa a IA lê e quanto ela espera antes de responder." />
        <div className={s.pilha}>
          <span id="ia-janela-rotulo" className={s.rotulo}>
            Mensagens que a IA lê antes de responder: {form.context_window_size}
          </span>
          <Slider
            aria-labelledby="ia-janela-rotulo"
            min={10}
            max={50}
            step={1}
            value={[form.context_window_size]}
            onValueChange={([v]) => setForm({ ...form, context_window_size: v })}
          />
          <p className={s.meta}>Mais mensagens melhoram a resposta e deixam cada chamada mais cara. 20 é um bom começo.</p>
        </div>
        <div className={s.grade} data-colunas="2">
          {/* Texto com teclado de números: o campo numérico do navegador recusa a vírgula. */}
          <Campo
            id="delay" rotulo="Espera antes de responder (segundos)" type="text" inputMode="decimal"
            value={segundos.response_delay_ms}
            onChange={(e) => setSegundos({ ...segundos, response_delay_ms: e.target.value })}
            onBlur={() => sairDoCampoDeSegundos("response_delay_ms")}
            dica="Parece alguém digitando antes de responder."
          />
          <Campo
            id="cooldown" rotulo="Intervalo mínimo entre respostas (segundos)" type="text" inputMode="decimal"
            value={segundos.cooldown_ms}
            onChange={(e) => setSegundos({ ...segundos, cooldown_ms: e.target.value })}
            onBlur={() => sairDoCampoDeSegundos("cooldown_ms")}
            dica="Evita respostas repetidas quando chegam várias mensagens seguidas. 0 desliga."
          />
        </div>
      </Cartao>

      <Cartao ariaLabelledby="ia-equipe-titulo">
        <CartaoTopo id="ia-equipe-titulo" titulo="Quando passar para a equipe" apoio="Quando a conversa sai da IA e vai para uma pessoa." />
        <div className={s.grade} data-colunas="2">
          <Campo
            id="keywords" rotulo="Palavras que pedem uma pessoa" className={s.inteira} value={keywordsText}
            onChange={(e) => setKeywordsText(e.target.value)} placeholder="falar com humano, atendente, reclamação" dica="Separe por vírgula."
          />
          <Campo
            id="max_turns" rotulo="Máximo de respostas da IA" type="number" min="0" value={form.max_ai_turns_before_human}
            onChange={(e) => setForm({ ...form, max_ai_turns_before_human: Number(e.target.value) })}
            dica="Ao chegar nele, a conversa vai para a equipe. 0 é sem limite."
          />
        </div>
        <LinhaDoInterruptor texto="Passar para a equipe quando o cliente estiver insatisfeito">
          <Switch
            checked={triggers.negative_sentiment}
            onCheckedChange={(v) => setTriggers({ ...triggers, negative_sentiment: v })}
          />
        </LinhaDoInterruptor>
      </Cartao>

      {/* Detecção de intenção de compra (Parte 6 do Sprint 10A). */}
      <Cartao ariaLabelledby="ia-intencao-titulo">
        <CartaoTopo
          id="ia-intencao-titulo"
          titulo="Intenção de compra"
          apoio="Quando o cliente usa uma destas palavras, a IA segue atendendo, a equipe é avisada e o negócio pode mudar de etapa sozinho."
        />
        <Campo
          id="intent-keywords" rotulo="Palavras e frases que mostram intenção" value={intentKeywordsText}
          onChange={(e) => setIntentKeywordsText(e.target.value)} placeholder="quero comprar, fechar, quanto custa, me manda a proposta"
          dica="Separe por vírgula." data-testid="intent-keywords"
        />
        <LinhaDoInterruptor texto="Avisar a pessoa responsável">
          <Switch
            aria-label="Avisar a pessoa responsável ao detectar intenção de compra"
            checked={intent.notify}
            onCheckedChange={(v) => setIntent({ ...intent, notify: v })}
            data-testid="intent-notify"
          />
        </LinhaDoInterruptor>
        <div className={s.grade} data-colunas="2">
          <CampoDeEscolha id="intent-stage" rotulo="Mover o negócio para a etapa">
            <Select
              value={intent.move_to_stage_id ?? "__none__"}
              onValueChange={(v) => setIntent({ ...intent, move_to_stage_id: v === "__none__" ? null : v })}
            >
              <SelectTrigger id="intent-stage" className={classesCampo.gatilho} data-testid="intent-stage">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Não mover</SelectItem>
                {(stages ?? []).map((stage) => (
                  <SelectItem key={stage.id} value={stage.id}>
                    <span className="inline-flex items-center gap-2">
                      <span className={s.cor} style={{ background: stage.color }} aria-hidden />
                      {stage.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
        </div>
        <LinhaDoInterruptor texto="Passar a conversa para a equipe na hora">
          <Switch
            checked={intent.take_over}
            onCheckedChange={(v) => setIntent({ ...intent, take_over: v })}
            data-testid="intent-take-over"
          />
        </LinhaDoInterruptor>
      </Cartao>

      {/* Ações da IA no funil: a IA enxerga as etapas e move (ou sugere) pela ferramenta mover_etapa. */}
      <Cartao ariaLabelledby="ia-funil-titulo" data-testid="funnel-actions">
        <CartaoTopo
          id="ia-funil-titulo"
          titulo="Ações no funil"
          apoio="A IA acompanha o funil e, quando o cliente avança ou desiste, muda o negócio de etapa com um motivo. Cada mudança fica no histórico do negócio."
        />
        <LinhaDoInterruptor texto="A IA pode mudar o negócio de etapa">
          <Switch
            checked={funnel.enabled}
            onCheckedChange={(v) => setFunnel({ ...funnel, enabled: v })}
            data-testid="funnel-enabled"
          />
        </LinhaDoInterruptor>
        {funnel.enabled && (
          <>
            <div className={s.grade} data-colunas="2">
              <CampoDeEscolha id="funnel-mode" rotulo="Como agir">
                <Select
                  value={funnel.mode}
                  onValueChange={(v) => setFunnel({ ...funnel, mode: v === "suggest" ? "suggest" : "auto" })}
                >
                  <SelectTrigger id="funnel-mode" className={classesCampo.gatilho} data-testid="funnel-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Mover sozinha e registrar o motivo</SelectItem>
                    <SelectItem value="suggest">Só sugerir: avisa o responsável e anota na ficha</SelectItem>
                  </SelectContent>
                </Select>
              </CampoDeEscolha>
            </div>
            <div className={s.campoDeEscolha} role="group" aria-labelledby="ia-etapas-rotulo">
              <span id="ia-etapas-rotulo" className={s.rotulo}>Etapas que a IA pode usar (nenhuma marcada vale todas)</span>
              <div className={s.etapas}>
                {(stages ?? []).map((stage) => {
                  const marcada = funnel.allowed_stage_ids.includes(stage.id);
                  return (
                    <label key={stage.id} className={s.interruptor}>
                      <Checkbox
                        aria-label={`IA pode mover para ${stage.name}`}
                        checked={marcada}
                        onCheckedChange={(v) =>
                          setFunnel({
                            ...funnel,
                            allowed_stage_ids: v
                              ? [...funnel.allowed_stage_ids, stage.id]
                              : funnel.allowed_stage_ids.filter((id) => id !== stage.id),
                          })}
                      />
                      <span className={s.cor} style={{ background: stage.color }} aria-hidden />
                      {stage.name}
                    </label>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </Cartao>

      {/* Abordagem ativa: a IA manda a primeira mensagem (ação "Abordar pelo WhatsApp com a IA" nas automações). */}
      <Cartao ariaLabelledby="ia-abordagem-titulo" data-testid="outreach-settings">
        <CartaoTopo
          id="ia-abordagem-titulo"
          titulo="Abordagem ativa"
          apoio={'Usada pela ação "Abordar pelo WhatsApp com a IA" das automações, por exemplo quando um lead chega pelo formulário. O que a IA pode mandar depende de como o WhatsApp está conectado.'}
        />

        {canal.provider === null && (
          <Aviso tom="info" compacto>
            Nenhum canal de WhatsApp conectado. Conecte um em{" "}
            <Link to="/settings/canais" className="font-medium underline underline-offset-2 hover:decoration-2">Configurações › Canais</Link>{" "}
            para a abordagem ativa funcionar.
          </Aviso>
        )}

        {semNumeroQueProspecta && (
          <div data-testid="outreach-sem-numero-ativo">
            <Aviso tom="atencao" titulo="Nenhum número prospecta">
              Todos os números conectados estão como “Só responde”. Para a IA iniciar conversas, mude o papel de um
              deles em{" "}
              <Link to="/settings/canais" className="font-medium underline underline-offset-2 hover:decoration-2">Configurações › Canais</Link>.
            </Aviso>
          </div>
        )}

        {canal.provider === "evolution" && (
          <>
            <div data-testid="outreach-evolution-alert">
              <Aviso tom="atencao" titulo="Alto risco de bloqueio do número">
                Seu WhatsApp está conectado pelo Evolution, que não é a API oficial. Abordagem ativa por
                esse canal tem alto risco de o WhatsApp bloquear o número da empresa. Ao ligar esta ação,
                você assume esse risco.
              </Aviso>
            </div>
            <AreaTexto
              id="outreach-instruction" rotulo="Instrução de abertura (a IA escreve a mensagem)" linhas={3}
              value={outreach.instruction}
              onChange={(e) => setOutreach({ ...outreach, instruction: e.target.value })}
              placeholder="Apresente-se, diga que recebeu o contato pelo site, mostre que sabe do que ele precisa e faça uma pergunta curta."
              data-testid="outreach-instruction"
            />
          </>
        )}

        {(canal.provider === "meta_official" || canal.provider === "zernio") && (
          <>
            <p className={s.texto}>
              Na API oficial, a primeira mensagem para quem nunca falou com a empresa precisa ser um modelo
              aprovado pela Meta. A IA assume a conversa quando o lead responde.
            </p>
            <div className={s.grade} data-colunas="2">
              <div className={s.pilha}>
                <CampoDeEscolha id="outreach-template" rotulo="Modelo aprovado">
                  <Select
                    value={outreach.template_name ?? "__none__"}
                    onValueChange={(v) => {
                      const t = templatesAprovados.find((x) => x.name === v);
                      setOutreach({
                        ...outreach,
                        template_name: v === "__none__" ? null : v,
                        template_language: t?.language ?? outreach.template_language,
                      });
                    }}
                  >
                    <SelectTrigger id="outreach-template" className={classesCampo.gatilho} aria-label="Modelo aprovado para a abordagem ativa" data-testid="outreach-template">
                      <SelectValue placeholder={carregandoTemplates ? "Carregando…" : "Escolha um modelo"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Nenhum (abordagem desligada neste canal)</SelectItem>
                      {templatesAprovados.map((t) => (
                        <SelectItem key={t.name} value={t.name}>
                          {t.name} ({t.language}{t.param_count > 0 ? `, ${t.param_count} variável${t.param_count > 1 ? "is" : ""}` : ""})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CampoDeEscolha>
                {!carregandoTemplates && templatesAprovados.length === 0 && (
                  <p className={s.meta}>Nenhum modelo aprovado ainda. Crie um em Campanhas e espere a aprovação da Meta.</p>
                )}
                <div>
                  <BotaoLink to="/settings/campaigns?tab=templates" variante="discreto" tamanho="compacto">
                    Criar ou acompanhar modelos
                  </BotaoLink>
                </div>
              </div>
              {templateEscolhido && (
                <div className={s.campoDeEscolha}>
                  <span className={s.rotulo}>Texto do modelo</span>
                  <p className={s.modelo}>{templateEscolhido.body_text}</p>
                </div>
              )}
            </div>
            {templateEscolhido && templateEscolhido.param_count > 0 && (
              <div className={s.campoDeEscolha} role="group" aria-labelledby="ia-variaveis-rotulo">
                <span id="ia-variaveis-rotulo" className={s.rotulo}>
                  Variáveis do modelo, na ordem em que aparecem ({outreach.template_params.length} de {templateEscolhido.param_count})
                </span>
                <div className={s.etapas}>
                  {(["nome", "empresa"] as const).map((v) => (
                    <label key={v} className={s.interruptor}>
                      <Checkbox
                        aria-label={`O modelo usa a variável ${v}`}
                        checked={outreach.template_params.includes(v)}
                        onCheckedChange={(on) =>
                          setOutreach({
                            ...outreach,
                            template_params: on
                              ? [...outreach.template_params.filter((p) => p !== v), v]
                              : outreach.template_params.filter((p) => p !== v),
                          })}
                      />
                      {v === "nome" ? "Primeiro nome do contato" : "Empresa do contato"}
                    </label>
                  ))}
                </div>
                {outreach.template_params.length !== templateEscolhido.param_count && (
                  <p className={s.erro}>
                    O modelo espera {templateEscolhido.param_count} variáve{templateEscolhido.param_count > 1 ? "is" : "l"}; a Meta recusa o envio se a contagem não bater.
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </Cartao>

      <Cartao ariaLabelledby="ia-horario-titulo">
        <CartaoTopo
          id="ia-horario-titulo"
          titulo="Horário de atendimento"
          apoio="Fora deste horário a IA não responde, em nenhum canal. As mensagens ficam na conversa para a equipe atender no próximo período."
        />
        <div className={s.pilha}>
          {WEEK_DAYS.map((day) => {
            const wh = workingHours[day.key];
            return (
              <div key={day.key} className={s.dia}>
                <span className={s.nomeDoDia}>
                  <LinhaDoInterruptor texto={day.label}>
                    <Switch
                      aria-label={`Atender ${day.label}`}
                      checked={wh.enabled}
                      onCheckedChange={(v) => setWorkingHours({ ...workingHours, [day.key]: { ...wh, enabled: v } })}
                    />
                  </LinhaDoInterruptor>
                </span>
                <Campo
                  id={`horario-${day.key}-inicio`} rotulo={`${day.label}, começo`} rotuloOculto type="time" largura="curta"
                  value={wh.start} disabled={!wh.enabled}
                  onChange={(e) => setWorkingHours({ ...workingHours, [day.key]: { ...wh, start: e.target.value } })}
                />
                <span className={s.ate} aria-hidden="true">até</span>
                <Campo
                  id={`horario-${day.key}-fim`} rotulo={`${day.label}, fim`} rotuloOculto type="time" largura="curta"
                  value={wh.end} disabled={!wh.enabled}
                  onChange={(e) => setWorkingHours({ ...workingHours, [day.key]: { ...wh, end: e.target.value } })}
                />
              </div>
            );
          })}
        </div>
      </Cartao>
    </>
  );

  const conhecimento = (
    <>
      <p className={s.texto}>
        Os fatos marcados como sempre no prompt vão em toda resposta. Perguntas frequentes, objeções e documentos a IA
        encontra pela busca quando o cliente pergunta. O que ela não souber vira pendência.
      </p>
      <Segmentado<SubAba>
        rotulo="Partes do conhecimento"
        opcoes={OPCOES_DO_CONHECIMENTO}
        valor={subAbaConhecimento}
        aoMudar={setSubAbaConhecimento}
        className={s.abas}
        testId="knowledge-abas"
      />
      {subAbaConhecimento === "fatos" && <FatosDaAssistente sugestao={fatoSugerido} aoTerminar={() => setFatoSugerido(null)} />}
      {subAbaConhecimento === "documentos" && <DocumentosPanel />}
      {subAbaConhecimento === "pendencias" && <PendenciasPanel />}
      {subAbaConhecimento === "busca" && <BuscaPanel />}
      {subAbaConhecimento === "faqs" && (
        <KnowledgePanel
          id="faq"
          titulo="Perguntas frequentes"
          apoio="O que os clientes mais perguntam, com a resposta que a IA deve dar."
          nomeDoItem="pergunta"
          items={(faqs ?? []).map((f) => ({ id: f.id, a: f.question, b: f.answer }))}
          isLoading={loadingFaqs}
          labelA="Pergunta"
          labelB="Resposta"
          vazio={{
            oQueFalta: "Nenhuma pergunta frequente ainda",
            porQueImporta: "Comece do zero ou use um modelo pronto da Biblioteca.",
            acao: <LinkBiblioteca categoria="ai_faq" />,
          }}
          onSave={(input) => saveFAQ.mutateAsync({ id: input.id, question: input.a, answer: input.b })}
          onDelete={(id) => deleteFAQ.mutateAsync(id)}
          onImport={(rows) => importFAQs.mutateAsync(rows.map((r) => ({ question: r.a, answer: r.b })))}
        />
      )}
      {subAbaConhecimento === "objections" && (
        <KnowledgePanel
          id="objecao"
          titulo="Objeções"
          apoio="O que trava a venda e como a IA deve contornar."
          nomeDoItem="objeção"
          items={(objections ?? []).map((o) => ({ id: o.id, a: o.objection, b: o.response }))}
          isLoading={loadingObjections}
          labelA="Objeção"
          labelB="Como contornar"
          vazio={{
            oQueFalta: "Nenhuma objeção ainda",
            porQueImporta: "Comece do zero ou use um modelo pronto da Biblioteca.",
            acao: <LinkBiblioteca categoria="ai_objection" />,
          }}
          onSave={(input) => saveObjection.mutateAsync({ id: input.id, objection: input.a, response: input.b })}
          onDelete={(id) => deleteObjection.mutateAsync(id)}
          onImport={(rows) => importObjections.mutateAsync(rows.map((r) => ({ objection: r.a, response: r.b })))}
        />
      )}
      {subAbaConhecimento === "products" && <ProdutosDaIA produtos={products ?? []} />}
    </>
  );

  // O "Salvar configuração" grava Personalidade e Comportamento; as outras abas gravam por
  // conta própria. Com mudança sem salvar nessas duas, ele aparece também nas outras.
  const abaDoSalvar = aba === "personality" || aba === "behavior";
  const comSalvar = abaDoSalvar || haMudancaSemSalvar;

  return (
    <div className={s.secoes}>
      <Cartao ariaLabelledby="ia-atendimento-titulo">
        <CartaoTopo
          id="ia-atendimento-titulo"
          titulo="Atendimento por IA"
          apoio="Ligado, a IA responde sozinha as novas conversas do WhatsApp."
          acao={
            <Switch
              aria-label="Ativar o atendimento automático por IA"
              checked={form.is_active}
              disabled={alternando}
              onCheckedChange={alternarAtendimento}
              data-testid="ai-toggle"
            />
          }
        />
      </Cartao>

      <LeitorDoFatoSugerido aoLer={receberFato} />
      <Segmentado<AbaIa>
        rotulo="Partes da IA"
        opcoes={OPCOES_DAS_ABAS}
        valor={aba}
        aoMudar={setAba}
        className={s.abas}
        testId="ai-abas"
      />

      {aba === "personality" && personalidade}
      {aba === "behavior" && comportamento}
      {aba === "knowledge" && conhecimento}
      {aba === "origens" && <SourceProfilesPanel />}
      {aba === "analises" && <AnalysisSettingsPanel />}
      {aba === "versions" && <PromptVersionsPanel />}

      {comSalvar ? (
        <div className={s.fim}>
          {!abaDoSalvar ? (
            <p className={s.pendentes} data-testid="ai-mudancas-pendentes">Há mudanças sem salvar em Personalidade ou Comportamento.</p>
          ) : null}
          {/* Durante o show, salvar gravaria o texto que o cursor ainda está digitando. */}
          <Botao onClick={save} carregando={upsert.isPending} disabled={!!show} data-testid="ai-salvar">
            Salvar configuração
          </Botao>
        </div>
      ) : null}

      <AlertDialog open={confirmandoGerar} onOpenChange={setConfirmandoGerar}>
        <AlertDialogContent data-testid="ai-gerar-confirmar">
          <AlertDialogHeader>
            <AlertDialogTitle>Trocar o prompt pelo gerado?</AlertDialogTitle>
            <AlertDialogDescription>
              O texto do campo dá lugar a um prompt novo, feito com o contexto da empresa. Nada muda na IA até você salvar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void gerarPrompt()} data-testid="ai-gerar-confirmar-sim">Gerar o prompt</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
