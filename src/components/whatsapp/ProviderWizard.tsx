import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Check, ChevronLeft, MessageCircle } from "lucide-react";
import { Botao, BotaoLink, Estado, Giro, Selo, Simbolo, movimentoReduzido, type Classes } from "@/components/via";
import { GuiaEmVideo } from "@/components/guia/GuiaEmVideo";
import { LogoNoLadrilho } from "@/components/setup/telas/LogoDoProvedor";
import { PROVEDORES } from "@/components/setup/telas/provedores";
import { QualEscolher } from "@/components/setup/telas/QualEscolher";
import { EvolutionSetup } from "@/components/whatsapp/EvolutionSetup";
import { MetaSetup } from "@/components/whatsapp/MetaSetup";
import { ZernioSetup } from "@/components/whatsapp/ZernioSetup";
import { FalaDaAssistente } from "@/components/whatsapp/guia/Guia";
import { useSetProvider, type WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { guiaDoCanal } from "@/lib/guias";
import estilos from "./ProviderWizard.module.css";

const s = estilos as Classes<
  | "raiz" | "topo" | "icone" | "titulos" | "titulo" | "frase" | "passos" | "passo" | "marca" | "traco" | "oculto"
  | "olhoLinha" | "olho" | "opcoes" | "opcao" | "opcaoTextos" | "opcaoTitulo" | "opcaoDescricao" | "opcaoSelos" | "salvando"
  | "provedor" | "provedorTextos" | "provedorNome" | "provedorFrase"
  | "final" | "finalTextos" | "finalTitulo" | "finalTexto" | "finalAcoes" | "chegou" | "bolha"
>;

export type ProviderWizardStep = "choose" | "setup" | "done";
type Step = ProviderWizardStep;

const STEPS: { key: Step; label: string }[] = [
  { key: "choose", label: "Provedor" },
  { key: "setup", label: "Conexão" },
  { key: "done", label: "Pronto" },
];

const ID_TITULO_FINAL = "wizard-final-titulo";

/**
 * `onStepChange` avisa quem hospeda o wizard em que passo ele está.
 *
 * Existe porque cada tela de conexão (Evolution, Meta, Zernio) já tem o próprio
 * "Voltar", que volta à escolha do provedor. No onboarding isso aparecia junto
 * com o "Voltar" da etapa, e a tela ficava com dois botões idênticos e destinos
 * diferentes. Quem hospeda usa isso para esconder o seu enquanto o interno está
 * na tela. Configurações › Canais usa o "done" para reler as contas na hora (o
 * topo da tela deixa de dizer o que faltava).
 *
 * Desde 26/11/2026 o assistente guia cada jeito de conectar até o fim: a escolha
 * é a mesma do onboarding (com "Qual escolher?"), a conexão mostra o jeito
 * escolhido com os passos dele, e a conclusão é uma tela só, com o efeito e o
 * próximo passo.
 */
export function ProviderWizard({
  onDone,
  onStepChange,
  doneLabel = "Abrir as conversas",
  proximo,
  inicial,
}: {
  onDone: () => void;
  onStepChange?: (step: ProviderWizardStep) => void;
  /** Texto do botão de saída: em Configurações › Canais volta para a lista de contas, não para as Conversas. */
  doneLabel?: string;
  /** O próximo passo da conclusão, quando não é o `onDone` (em Canais: ver as conversas). */
  proximo?: { rotulo: string; para: string };
  /**
   * Abre já no jeito de conectar (o aviso de Canais, a linha da conta, o fim do
   * tour e o convite do canto levam direto ao passo que falta). `instanciaId`:
   * a instância da Evolution cujo QR Code reabrir.
   */
  inicial?: { provider: WhatsAppProvider; instanciaId?: string | null };
}) {
  const setProvider = useSetProvider();
  const [step, setStep] = useState<Step>(inicial ? "setup" : "choose");
  const [provider, setProvider_] = useState<WhatsAppProvider | null>(inicial?.provider ?? null);
  // A instância a reabrir vale só para a primeira conexão: trocar o jeito e voltar à
  // Evolution começa do zero (dá para criar outra instância).
  const [instanciaReabrir, setInstanciaReabrir] = useState<string | null>(
    inicial?.provider === "evolution" ? (inicial.instanciaId ?? null) : null,
  );
  const [primeiraMensagem, setPrimeiraMensagem] = useState<string | null>(null);
  const salvando = setProvider.isPending;
  // O guia em vídeo abre sozinho na primeira vez de cada forma; na volta, fica só o
  // botão do canto. Decide ao escolher e vale o passo inteiro: marcar a forma quando
  // o popup abre mudaria a "vez" do `GuiaEmVideo` e fecharia o popup na hora.
  const jaAbriu = useRef(new Set<WhatsAppProvider>());
  const [abreNestaVisita, setAbreNestaVisita] = useState(false);

  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const info = PROVEDORES.find((p) => p.id === provider) ?? null;

  const irPara = (destino: Step) => {
    if (destino === "choose") setInstanciaReabrir(null);
    setStep(destino);
    onStepChange?.(destino);
  };

  const chooseProvider = async (value: WhatsAppProvider) => {
    // Cartão travado (aria-disabled, para o foco não cair no body): o clique não grava de novo.
    if (salvando) return;
    setProvider_(value);
    setInstanciaReabrir(null);
    try {
      // Grava a escolha já aqui: as conversas e as campanhas dependem do provider,
      // e se o usuário abandonar no meio a config parcial ainda faz sentido.
      await setProvider.mutateAsync(value);
      setAbreNestaVisita(!jaAbriu.current.has(value));
      jaAbriu.current.add(value);
      irPara("setup");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o provedor.");
    }
  };

  const concluir = (info?: { primeiraMensagem?: string | null }) => {
    setPrimeiraMensagem(info?.primeiraMensagem ?? null);
    irPara("done");
  };

  return (
    <div className={s.raiz} data-identidade="via">
      {/* Só no passo do formulário: o vídeo começa nele. */}
      <GuiaEmVideo guia={step === "setup" ? guiaDoCanal(provider) : null} abrirSozinho={abreNestaVisita} />
      {/* Cabeçalho + passos. Na conexão, a barra é a do jeito escolhido (dentro da tela dele). */}
      <header className={s.topo}>
        <span className={s.icone} aria-hidden="true">
          <MessageCircle size={24} strokeWidth={1.75} />
        </span>
        <div className={s.titulos}>
          <h1 className={s.titulo}>Configurar WhatsApp</h1>
          <p className={s.frase}>Conecte um provedor para começar a atender pelo WhatsApp com IA.</p>
        </div>

        {step !== "setup" && (
          <ol className={s.passos} aria-label="Etapas">
            {STEPS.map((passo, i) => {
              const estado = i < stepIndex ? "feito" : i === stepIndex ? "atual" : "proximo";
              return (
                <li
                  key={passo.key}
                  className={s.passo}
                  data-estado={estado}
                  data-testid={`wizard-passo-${passo.key}`}
                  aria-current={estado === "atual" ? "step" : undefined}
                >
                  <span className={s.marca} aria-hidden="true">
                    {estado === "feito" ? <Check size={16} strokeWidth={2.25} /> : i + 1}
                  </span>
                  {passo.label}
                  {estado === "feito" && <span className={s.oculto}> (feito)</span>}
                  {i < STEPS.length - 1 && <span className={s.traco} aria-hidden="true" />}
                </li>
              );
            })}
          </ol>
        )}
      </header>

      {/* Passo 1: escolha do jeito de conectar, a mesma lista do onboarding */}
      {step === "choose" && (
        <>
          <FalaDaAssistente>
            São três jeitos de conectar. Se você ainda não tem a conta Business verificada na Meta, a Zernio é o caminho mais rápido.
          </FalaDaAssistente>
          <div className={s.olhoLinha}>
            <p className={s.olho} id="wizard-olho">
              Como você quer conectar o WhatsApp?
            </p>
            <QualEscolher />
          </div>
          <ul className={s.opcoes} aria-labelledby="wizard-olho">
            {PROVEDORES.map((opcao) => {
              const escolhido = salvando && provider === opcao.id;
              return (
                <li key={opcao.id}>
                  <button
                    type="button"
                    className={s.opcao}
                    onClick={() => void chooseProvider(opcao.id)}
                    // Não `disabled`: o botão desabilitado perde o foco, que cairia no body.
                    aria-disabled={salvando || undefined}
                    aria-busy={escolhido || undefined}
                    data-escolhido={escolhido || undefined}
                    data-testid={`wizard-provedor-${opcao.id}`}
                  >
                    <LogoNoLadrilho provedor={opcao.id} />
                    <span className={s.opcaoTextos}>
                      <span className={s.opcaoTitulo}>{opcao.titulo}</span>
                      <span className={s.opcaoDescricao}>{opcao.frase}</span>
                    </span>
                    {escolhido ? (
                      <span className={s.salvando}>
                        <Giro tamanho={16} />
                        Salvando a escolha…
                      </span>
                    ) : (
                      <span className={s.opcaoSelos}>
                        <Selo compacto tom={opcao.dificuldade.tom}>
                          {opcao.dificuldade.rotulo}
                        </Selo>
                        {opcao.oficial ? (
                          <Selo compacto tom="neutro">
                            Oficial
                          </Selo>
                        ) : (
                          <Estado tom="atencao" tamanho="meta" rotulo="Pode ser bloqueado" />
                        )}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {/* Passo 2: a conexão do jeito escolhido, com o guia completo (passos, fala da
          assistente, "Antes de começar"). "Vou terminar depois" volta para quem abriu o
          assistente: Canais passa a dizer o que falta. */}
      {step === "setup" && info && (
        <div className={s.provedor} data-testid="wizard-provedor-escolhido">
          <LogoNoLadrilho provedor={info.id} />
          <span className={s.provedorTextos}>
            <span className={s.provedorNome}>{info.titulo}</span>
            <span className={s.provedorFrase}>{info.frase}</span>
          </span>
          <Botao
            variante="discreto"
            tamanho="compacto"
            icone={<ChevronLeft size={16} strokeWidth={2} />}
            onClick={() => irPara("choose")}
            data-testid="wizard-trocar-jeito"
          >
            Trocar o jeito
          </Botao>
        </div>
      )}
      {step === "setup" && provider === "evolution" && (
        <EvolutionSetup
          guiado
          instanciaId={instanciaReabrir}
          onConnected={() => concluir()}
          onBack={() => irPara("choose")}
          onLater={onDone}
          onTrocarParaZernio={() => void chooseProvider("zernio")}
        />
      )}
      {step === "setup" && provider === "meta_official" && (
        <MetaSetup
          guiado
          onConnected={concluir}
          onBack={() => irPara("choose")}
          onLater={onDone}
          onTrocarParaZernio={() => void chooseProvider("zernio")}
        />
      )}
      {step === "setup" && provider === "zernio" && (
        <ZernioSetup guiado onConnected={() => concluir()} onBack={() => irPara("choose")} />
      )}

      {/* Passo 3: a conclusão, uma vez só, com o efeito e o próximo passo */}
      {step === "done" && (
        <Conclusao
          provider={provider}
          primeiraMensagem={primeiraMensagem}
          doneLabel={doneLabel}
          proximo={proximo}
          onDone={onDone}
          onOutroCanal={() => irPara("setup")}
        />
      )}
    </div>
  );
}

function Conclusao({
  provider, primeiraMensagem, doneLabel, proximo, onDone, onOutroCanal,
}: {
  provider: WhatsAppProvider | null;
  primeiraMensagem: string | null;
  doneLabel: string;
  proximo?: { rotulo: string; para: string };
  onDone: () => void;
  onOutroCanal: () => void;
}) {
  // O Símbolo nasce carregando e passa ao check no quadro seguinte, para o traço ser
  // desenhado (com movimento reduzido, já nasce no check). O foco vai ao título.
  const [simbolo, setSimbolo] = useState<"carregando" | "check">(() => (movimentoReduzido() ? "check" : "carregando"));
  useEffect(() => {
    document.getElementById(ID_TITULO_FINAL)?.focus({ preventScroll: true });
    if (simbolo === "check") return;
    const t = setTimeout(() => setSimbolo("check"), 120);
    return () => clearTimeout(t);
  }, [simbolo]);

  const zernio = provider === "zernio";
  const titulo = zernio ? "Tudo certo, canal conectado pela Zernio." : "Tudo certo, WhatsApp conectado.";
  const texto = zernio
    ? "Quer atender também em outra rede? Dá para ligar agora ou depois."
    : primeiraMensagem !== null
      ? "A primeira mensagem chegou e já está nas Conversas."
      : "As mensagens que chegarem aparecem nas Conversas.";

  return (
    <section className={s.final} aria-labelledby={ID_TITULO_FINAL} data-testid="wizard-final">
      <Simbolo estado={simbolo} tamanho={96} rotulo="Canal conectado" />
      <div className={s.finalTextos}>
        <Estado tom="sucesso" rotulo="Conectado" />
        <h2 id={ID_TITULO_FINAL} className={s.finalTitulo} tabIndex={-1}>
          {titulo}
        </h2>
        <p className={s.finalTexto}>{texto}</p>
        {primeiraMensagem && (
          <div className={s.chegou}>
            <span className={s.bolha}>{primeiraMensagem}</span>
          </div>
        )}
        {provider === "evolution" && (
          <p className={s.finalTexto}>Para não ser bloqueado: evite mandar muitas mensagens seguidas para quem não te chamou.</p>
        )}
        <p className={s.finalTexto}>
          O número começa como “Só responde”: ele atende quem escreve. Para ele também iniciar conversas, mude o papel
          dele em Contas conectadas.
        </p>
        <div className={s.finalAcoes}>
          {proximo ? (
            <>
              <BotaoLink to={proximo.para} iconeDepois={<ArrowRight size={18} strokeWidth={2} />} data-testid="wizard-proximo">
                {proximo.rotulo}
              </BotaoLink>
              <Botao variante="discreto" onClick={onDone}>
                {doneLabel}
              </Botao>
            </>
          ) : (
            <Botao onClick={onDone} iconeDepois={<ArrowRight size={18} strokeWidth={2} />}>
              {doneLabel}
            </Botao>
          )}
          {zernio && (
            <Botao variante="discreto" onClick={onOutroCanal} data-testid="wizard-outro-canal">
              Conectar outro canal
            </Botao>
          )}
        </div>
      </div>
    </section>
  );
}
