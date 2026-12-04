import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { GuiaEmVideo } from "@/components/guia/GuiaEmVideo";
import { EvolutionSetup } from "@/components/whatsapp/EvolutionSetup";
import { MetaSetup } from "@/components/whatsapp/MetaSetup";
import { ZernioSetup } from "@/components/whatsapp/ZernioSetup";
import { useSaveSetupStep, useSkipSetupStep } from "@/hooks/useSetup";
import { useSetProvider, type WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { guiaDoCanal } from "@/lib/guias";
import {
  Botao,
  Estado,
  Selo,
  Simbolo,
  movimentoReduzido,
  rolarAteEMedir,
  useVooSimbolo,
  type PontoSimbolo,
} from "@/components/via";
import { ANUNCIO_FUSAO, FusaoCanal } from "@/components/setup/fusao";
import { AlturaAnimada, useTrocaSuave } from "./Painel";
import { GlifoWhatsApp, LogoNoLadrilho } from "./LogoDoProvedor";
import { APRESENTACAO_MS, ApresentacaoDoProvedor } from "./ApresentacaoDoProvedor";
import { PROVEDORES } from "./provedores";
import { QualEscolher } from "./QualEscolher";
import s from "./Canal.module.css";

const idLinha = (p: WhatsAppProvider) => `canal-linha-${p}`;
const ID_CHECK = "canal-check";
const ID_MIRA = "canal-nasce-mira";
const ID_TITULO_SUCESSO = "canal-sucesso-titulo";
const ID_VOLTAR = "canal-voltar";

/** Tempos da chegada com o símbolo em voo (dossiê B2): mira, voo, o cartão nasce, a entrada termina. */
const CHEGADA = { mira: 60, voo: 900, nasce: 1080, entrada: 780 } as const;

type Entrada = "espera" | "nascendo" | null;
type Vista = "lista" | "sucesso" | WhatsAppProvider;

function focar(id: string, depoisMs = 0) {
  setTimeout(() => document.getElementById(id)?.focus({ preventScroll: true }), depoisMs);
}

/**
 * O canal de atendimento, o último passo antes do preparo (Assistente → Seu negócio →
 * Seu CRM → Seus dados → Atendente → Canal → Plataforma).
 *
 * O padrão "lista" do dossiê (B2): coluna central, cabeçalho centrado e um cartão
 * branco em acordeão. Escolher um provedor grava a escolha na hora, mostra a marca
 * dele em tela cheia e abre o painel no mesmo cartão: a linha vira o cabeçalho e o
 * formulário de Configurações › Canais entra embaixo (uma implementação só). Conectou,
 * o painel vira o sucesso com o check; "Continuar" roda a fusão do logo com o Símbolo
 * e entrega o símbolo pousado no lugar do check, para o preparo.
 *
 * A chave da Anthropic não é pedida aqui: a conversa a oferece quando a IA da
 * plataforma falha, e ela fica também em Configurações.
 *
 * Chegando da conversa com o símbolo em voo, o cartão nasce dele.
 */
export function TelaCanal({ onPronto }: { onPronto: (r: { provedor: WhatsAppProvider | null }) => void }) {
  const setProvider = useSetProvider();
  const salvarEtapa = useSaveSetupStep();
  const pularEtapa = useSkipSetupStep();
  const voo = useVooSimbolo();
  const vooRef = useRef(voo);
  vooRef.current = voo;

  const [escolhido, setEscolhido] = useState<WhatsAppProvider | null>(null);
  const [conectou, setConectou] = useState(false);
  const [preparando, setPreparando] = useState(false);
  const [apresentando, setApresentando] = useState<WhatsAppProvider | null>(null);
  const [fusao, setFusao] = useState<PontoSimbolo | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const acordando = useRef(false);
  // O guia em vídeo abre sozinho na primeira vez de cada forma. A decisão é tomada
  // ao escolher e vale a visita inteira: marcar a forma quando o popup abre mudaria
  // a "vez" do `GuiaEmVideo` e fecharia o popup na hora.
  const jaAbriu = useRef(new Set<WhatsAppProvider>());
  const [abreNestaVisita, setAbreNestaVisita] = useState(false);

  // A chegada decide na montagem: com o símbolo em voo, o cartão espera por ele.
  const [chegouVoando] = useState(() => voo.ativo && !movimentoReduzido());
  const [entrada, setEntrada] = useState<Entrada>(chegouVoando ? "espera" : null);

  const alvo: Vista = conectou && escolhido ? "sucesso" : (escolhido ?? "lista");
  const { atual: vista, saindo } = useTrocaSuave<Vista>(alvo);
  // Na saída do sucesso a vista ainda mostra o canal por um instante, já sem escolha.
  const ultimo = useRef<WhatsAppProvider | null>(null);
  if (escolhido) ultimo.current = escolhido;
  const info = PROVEDORES.find((p) => p.id === (vista === "sucesso" ? ultimo.current : vista)) ?? null;

  // O foco depois de uma troca de vista: o botão clicado some com a vista antiga e
  // o alvo só existe quando a nova entra (depois de `TROCA_MS`, e com a marca do
  // provedor ainda na frente). Em vez de adivinhar o tempo, o foco espera o alvo
  // aparecer na vista nova.
  const focoPendente = useRef<string | null>(null);
  useEffect(() => {
    const id = focoPendente.current;
    if (!id || saindo) return;
    const el = document.getElementById(id);
    if (!el) return;
    focoPendente.current = null;
    el.focus({ preventScroll: true });
  });

  /* ---------- chegada com o símbolo em voo (vindo da conversa) ---------- */
  useEffect(() => {
    const v = vooRef.current;
    if (!v.ativo) return;
    const primeiroFoco = () => idLinha(PROVEDORES[0].id);
    if (movimentoReduzido()) {
      v.soltar();
      focar(primeiroFoco());
      return;
    }
    const ts: Array<ReturnType<typeof setTimeout>> = [];
    let vivo = true;
    const nascer = (aposMs: number) => {
      ts.push(
        setTimeout(() => {
          setEntrada("nascendo");
          vooRef.current.soltar({ desvanecer: true });
        }, aposMs),
        setTimeout(() => {
          setEntrada(null);
          focar(primeiroFoco());
        }, aposMs + CHEGADA.entrada),
      );
    };
    ts.push(
      setTimeout(() => {
        void rolarAteEMedir(ID_MIRA).then((ponto) => {
          if (!vivo) return;
          if (!ponto) {
            nascer(0);
            return;
          }
          void vooRef.current.voar({ ...ponto, tamanho: 96 }, { duracaoMs: CHEGADA.voo });
          ts.push(setTimeout(() => vooRef.current.legenda(null), CHEGADA.voo));
          nascer(CHEGADA.nasce);
        });
      }, CHEGADA.mira),
    );
    return () => {
      vivo = false;
      ts.forEach(clearTimeout);
    };
  }, []);

  /* ---------- escolha ---------- */

  // Grava a escolha já aqui: inbox e campanhas dependem do provider, e abandonar no meio
  // ainda deixa a configuração parcial válida.
  const escolher = async (p: WhatsAppProvider) => {
    if (preparando) return;
    setPreparando(true);
    try {
      await setProvider.mutateAsync(p);
    } catch {
      toast.error("Não deu para registrar a forma de conectar. Confira a sua internet e tente de novo.");
      setPreparando(false);
      return;
    }
    setPreparando(false);
    const abre = !jaAbriu.current.has(p);
    jaAbriu.current.add(p);
    setAbreNestaVisita(abre);
    if (APRESENTACAO_MS > 0) setApresentando(p);
    // Sem a marca na frente, o popup abre junto com o painel e leva o foco ao X: ir
    // ao "Voltar" roubaria o foco para trás do popup. Com a marca, o "Voltar" segura
    // o foco até o popup abrir (a linha clicada some, e o foco cairia no body).
    focoPendente.current = abre && APRESENTACAO_MS === 0 ? null : ID_VOLTAR;
    setEscolhido(p);
  };

  const voltar = () => {
    const antes = escolhido;
    if (antes) focoPendente.current = idLinha(antes);
    setEscolhido(null);
    setConectou(false);
  };

  const conectado = async () => {
    try {
      await salvarEtapa.mutateAsync({ step: "canal" });
    } catch {
      toast.error("O canal conectou, mas não deu para registrar a etapa. Tente de novo em Configurações.");
    }
    focoPendente.current = ID_TITULO_SUCESSO;
    setConectou(true);
  };

  const depois = async () => {
    try {
      await pularEtapa.mutateAsync({ step: "canal" });
    } catch {
      toast.error("Não deu para registrar a etapa. Confira a sua internet e tente de novo.");
      return;
    }
    onPronto({ provedor: null });
  };

  /* ---------- saída: a fusão ---------- */

  const acordar = async () => {
    if (acordando.current || !escolhido) return;
    acordando.current = true;
    const provedor = escolhido;
    // Com movimento reduzido não há fusão nem voo: o preparo aparece no estado
    // final, com o símbolo dele.
    if (movimentoReduzido()) {
      onPronto({ provedor });
      return;
    }
    const ponto = await rolarAteEMedir(ID_CHECK);
    if (!ponto) {
      onPronto({ provedor });
      return;
    }
    setAnuncio(ANUNCIO_FUSAO);
    setFusao(ponto);
  };

  const fimDaFusao = useCallback(
    (ponto: PontoSimbolo) => {
      // A fusão com movimento reduzido termina na hora: sem viajante, nada a pousar.
      if (!movimentoReduzido()) vooRef.current.pousar(ponto, "acordada");
      onPronto({ provedor: escolhido });
    },
    [escolhido, onPronto],
  );

  /* ---------- tela ---------- */

  const linkDepois = (testid: string) => (
    <button
      type="button"
      className={s.link}
      onClick={() => void depois()}
      disabled={pularEtapa.isPending}
      data-testid={testid}
    >
      Fazer depois
    </button>
  );

  return (
    <section
      className={s.secao}
      data-identidade="via"
      data-testid="tela-canal"
      data-chegada={entrada ?? undefined}
      aria-labelledby="canal-titulo"
    >
      {apresentando && <ApresentacaoDoProvedor provedor={apresentando} onFim={() => setApresentando(null)} />}
      {/* O guia segue a vista (e não a escolha): entra com o painel e sai com ele.
          Some enquanto a marca do provedor está na frente, para o botão do canto
          não ficar por baixo dela (alcançável pelo Tab) nem piscar quando ela sai. */}
      <GuiaEmVideo
        guia={!apresentando && vista !== "lista" && vista !== "sucesso" ? guiaDoCanal(vista) : null}
        abrirSozinho={abreNestaVisita && !apresentando}
      />
      {fusao && escolhido && <FusaoCanal provedor={escolhido} origem={fusao} onFim={fimDaFusao} />}
      <p className={s.sr} role="status" aria-live="polite">
        {anuncio}
      </p>

      <div className={s.pagina}>
        <header className={s.cab} data-entrada={chegouVoando ? undefined : ""}>
          <span className={s.seloCanal}>
            <GlifoWhatsApp />
            Canal
          </span>
          <h1 id="canal-titulo" className={s.titulo} tabIndex={-1}>
            Conecte o canal de atendimento
          </h1>
          <p className={s.sub}>É por ele que a sua atendente vai conversar com os clientes.</p>
        </header>

        <div className={s.palco} data-entrada={chegouVoando ? undefined : ""} style={{ "--via-ordem": 1 } as CSSProperties}>
          <span id={ID_MIRA} className={s.nasceMira} aria-hidden="true" />
          <div className={s.cartao} data-chegada={entrada ?? undefined} data-testid="setup-canal-painel">
            <div {...(entrada === "espera" ? { inert: "" } : {})}>
              <AlturaAnimada>
                <div key={vista} className={s.vista} data-saindo={saindo || undefined}>
                  {vista === "lista" && (
                    <>
                      <div className={s.olhoLinha}>
                        <p className={s.olho} id="canal-olho">
                          Escolha como conectar
                        </p>
                        <QualEscolher />
                      </div>
                      <ul className={s.lista} aria-labelledby="canal-olho">
                        {PROVEDORES.map((p) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              id={idLinha(p.id)}
                              className={s.linha}
                              onClick={() => void escolher(p.id)}
                              // Não `disabled`: o botão desabilitado perde o foco, que cairia no body.
                              aria-disabled={preparando || undefined}
                              data-testid={`setup-canal-${p.id}`}
                            >
                              <LogoNoLadrilho provedor={p.id} />
                              <span className={s.texto}>
                                <span className={s.nome}>{p.titulo}</span>
                                <span className={s.frase}>{p.frase}</span>
                                <span className={s.selos}>
                                  <Selo compacto tom={p.dificuldade.tom}>
                                    {p.dificuldade.rotulo}
                                  </Selo>
                                  {p.oficial ? (
                                    <Selo compacto tom="neutro">
                                      Oficial
                                    </Selo>
                                  ) : (
                                    <Estado tom="atencao" tamanho="meta" rotulo="Pode ser bloqueado" />
                                  )}
                                </span>
                              </span>
                              <ChevronRight className={s.seta} size={18} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}

                  {vista !== "lista" && vista !== "sucesso" && info && (
                    <div className={s.painel}>
                      <div className={s.painelCab}>
                        <LogoNoLadrilho provedor={info.id} />
                        <span className={s.texto}>
                          <span className={s.nome}>{info.titulo}</span>
                          <span className={s.frase}>{info.frase}</span>
                        </span>
                        <Botao
                          id={ID_VOLTAR}
                          variante="discreto"
                          tamanho="compacto"
                          icone={<ChevronLeft size={16} strokeWidth={2} />}
                          onClick={voltar}
                          data-testid="setup-canal-trocar"
                        >
                          Voltar
                        </Botao>
                      </div>
                      <div className={s.formulario} data-testid="setup-canal-cartao">
                        {vista === "evolution" && <EvolutionSetup onConnected={() => void conectado()} />}
                        {vista === "meta_official" && <MetaSetup onConnected={() => void conectado()} />}
                        {vista === "zernio" && <ZernioSetup onConnected={() => void conectado()} />}
                      </div>
                      {/* A API oficial só termina quando a Meta confirma o webhook (MetaSetup): quem
                          não termina agora segue o onboarding, e o fim do tour volta a este passo. */}
                      <p className={s.painelPe}>
                        Não dá para terminar agora? {linkDepois("setup-skip-channel-cartao")}. No fim do tour, eu volto
                        a este passo com você.
                      </p>
                    </div>
                  )}

                  {vista === "sucesso" && info && (
                    <div className={s.sucesso} data-testid="canal-sucesso" data-fusao={fusao ? "" : undefined}>
                      <span className={s.checkLugar}>
                        <CheckDoCanal />
                      </span>
                      <div className={s.sucessoTexto} {...(fusao ? { inert: "" } : {})}>
                        <Estado tom="sucesso" rotulo="Conectado" />
                        <h2 id={ID_TITULO_SUCESSO} className={s.sucessoTitulo} tabIndex={-1}>
                          Tudo certo, {info.canal} conectado.
                        </h2>
                        <p className={s.sucessoFrase}>A sua atendente já pode receber as mensagens que chegarem.</p>
                        <div className={s.acoes}>
                          <Botao
                            tamanho="grande"
                            iconeDepois={<ArrowRight size={18} strokeWidth={2} />}
                            onClick={() => void acordar()}
                            data-testid="canal-acordar"
                          >
                            Continuar
                          </Botao>
                          <Botao variante="discreto" onClick={voltar} data-testid="canal-trocar-conexao">
                            Trocar conexão
                          </Botao>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </AlturaAnimada>
            </div>
          </div>
        </div>

        {vista === "lista" && (
          <p className={s.depois} data-entrada={chegouVoando ? undefined : ""} style={{ "--via-ordem": 2 } as CSSProperties}>
            {linkDepois("setup-skip-channel")}
            <span>Até conectar, a atendente não recebe nem responde mensagens.</span>
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * O check do sucesso: o Símbolo em `check` de 96 px. Nasce carregando e passa ao
 * check no quadro seguinte, para o traço ser desenhado (com movimento reduzido, já
 * nasce no check). É o ponto de partida da fusão.
 */
function CheckDoCanal() {
  const [estado, setEstado] = useState<"carregando" | "check">(() => (movimentoReduzido() ? "check" : "carregando"));
  useEffect(() => {
    if (estado === "check") return;
    const t = setTimeout(() => setEstado("check"), 120);
    return () => clearTimeout(t);
  }, [estado]);
  return <Simbolo id={ID_CHECK} tamanho={96} estado={estado} rotulo="Canal conectado" />;
}
