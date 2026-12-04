import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle, CheckCircle2, PlusCircle, QrCode, RefreshCw, ServerCog, Smartphone,
} from "lucide-react";
import { Aviso, Botao, Giro, type Classes } from "@/components/via";
import { normalizarServerUrl } from "@/lib/evolutionUrl";
import { supabase } from "@/integrations/supabase/client";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import {
  useConnectEvolution, useEvolutionInstances, useEvolutionStatus, useSyncEvolutionStatus,
  type EvolutionServerInstance,
} from "@/hooks/useWhatsAppConfig";
import {
  AntesDeComecar, DicaOndeAcho, EsperaAoVivo, FalaDaAssistente, OndeAcho, PassosDoGuia,
} from "./guia/Guia";
import { useOndeAcho } from "./guia/useOndeAcho";
import estilos from "./Conexao.module.css";

const s = estilos as Classes<
  | "raiz" | "grade" | "inteiro" | "campo" | "rotulo" | "entrada" | "linhaCampo" | "dica" | "ok" | "erroLinha"
  | "iconeLinha" | "resumo" | "opcoes" | "opcao" | "opcaoTitulo" | "opcaoTextos" | "opcaoTexto" | "opcaoMarca" | "secao"
  | "secaoTopo" | "secaoTitulo" | "qr" | "qrTitulo" | "qrTexto" | "qrImagem" | "espera" | "acoes"
  | "rotuloLinha" | "linkAcao" | "qrPassos"
>;

interface Props {
  onConnected: () => void;
  /** Sem `onBack` não há botão "Voltar": quem envolve a tela (o setup) já oferece a troca. */
  onBack?: () => void;
  /**
   * Só no assistente "Configurar WhatsApp" (Configurações › Canais e Conversas):
   * a barra de passos, a fala da assistente e o "Antes de começar". O onboarding
   * não passa: lá a tela fica compacta, só com as dicas de cada campo.
   */
  guiado?: boolean;
  /**
   * Reabrir uma instância que já existe (Canais: "Mostrar o QR Code" /
   * "Reconectar pelo QR Code"). Pula o "Antes de começar" e vai direto ao QR, que
   * o poll do status traz do banco quando há um válido.
   */
  instanciaId?: string | null;
  /** A saída do "Antes de começar" para quem não tem servidor: troca para a Zernio. */
  onTrocarParaZernio?: () => void;
  /** "Vou terminar depois" no passo do QR Code: a pessoa sai e volta pelo aviso de Canais. */
  onLater?: () => void;
  rotuloDepois?: string;
}

/** Os passos do guia da Evolution. */
const PASSOS = ["Antes de começar", "Servidor", "Instância", "QR Code"] as const;

const DICA_CHAVE_DE_INSTANCIA =
  "Ela parece ser a chave de uma instância, não a global. Use a AUTHENTICATION_API_KEY, a mesma que abre o Manager.";
const DICA_SERVIDOR_FORA =
  "Abra o endereço no navegador para ver se o servidor está no ar. Se não abrir, fale com quem instalou a Evolution.";

/**
 * O próximo passo para a falha do "Testar conexão", lido da mensagem que a
 * function devolve (supabase/functions/evolution-list-instances e
 * _shared/evolution.ts): 401 é a chave de instância no lugar da global; sem
 * resposta (fora do ar, tempo esgotado, 5xx) é o servidor. O resto já diz o que fazer.
 */
function proximoPassoDoErro(mensagem: string): string | null {
  if (/\b401\b|unauthori[sz]ed|recusou a api key|chave recusada/i.test(mensagem)) return DICA_CHAVE_DE_INSTANCIA;
  if (/não respondeu|nao respondeu|alcançar|alcancar|timed? ?out|fetch failed|erro interno|\b5\d\d\b/i.test(mensagem)) return DICA_SERVIDOR_FORA;
  return null;
}

const DICA_ONDE_CHAVE =
  "É a AUTHENTICATION_API_KEY do servidor, a mesma senha que abre o Manager. A chave de uma instância não serve: com ela, o servidor responde 401.";

/** O que o `normalizarServerUrl` tirou do endereço digitado, para a tela dizer. */
function ajusteDaUrl(valor: string): "manager" | "outro" | null {
  const limpo = valor.trim();
  if (!limpo || normalizarServerUrl(limpo) === limpo) return null;
  return /\/manager\/*$/i.test(limpo) ? "manager" : "outro";
}

/** A instância reaberta pelos Canais: endereço e nome (a chave o navegador nunca lê). */
function useInstanciaReaberta(id: string | null | undefined) {
  return useQuery({
    queryKey: ["evolution-instancia", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("evolution_configs")
        .select("id, server_url, instance_name, status")
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

type Modo = "create" | "existing";

const ESTADO_LABEL: Record<string, string> = {
  open: "Conectada",
  connecting: "Aguardando pareamento",
  close: "Desconectada",
};

/**
 * Passo 2a do wizard: credenciais Evolution, escolha da instância (nova ou
 * existente) e QR Code.
 *
 * Depois de conectar, mostra o QR e faz poll do status da instância até o número
 * parear (o webhook da Evolution atualiza `status` para "connected").
 */
export function EvolutionSetup({
  onConnected, onBack, guiado = false, instanciaId = null, onTrocarParaZernio, onLater, rotuloDepois = "Vou terminar depois",
}: Props) {
  const connect = useConnectEvolution();
  const listar = useEvolutionInstances();
  const sincronizar = useSyncEvolutionStatus();
  const queryClient = useQueryClient();
  const onde = useOndeAcho();
  const reabrindo = !!instanciaId;
  const { data: instancia } = useInstanciaReaberta(instanciaId);
  // "Antes de começar" só no assistente, e não para quem reabre uma instância.
  const [antes, setAntes] = useState(guiado && !reabrindo);
  const [form, setForm] = useState({
    server_url: "",
    api_key: "",
    instance_name: "",
    display_name: "",
  });
  const [modo, setModo] = useState<Modo | null>(null);
  const [servidorOk, setServidorOk] = useState(false);
  const [erroServidor, setErroServidor] = useState<string | null>(null);
  const [instancias, setInstancias] = useState<EvolutionServerInstance[] | null>(null);
  const [selecionada, setSelecionada] = useState<EvolutionServerInstance | null>(null);
  const [instanceId, setInstanceId] = useState<string | null>(instanciaId);
  const [qrCode, setQrCode] = useState<string | null>(null);
  // O endereço que o CRM ajustou (tirou o /manager, a barra do fim): a tela diz o que mudou.
  const [ajusteUrl, setAjusteUrl] = useState<"manager" | "outro" | null>(null);
  // Reabrindo: depois que a chave confirmada gerou um código, ela fica no formulário
  // e o "Gerar QR novamente" segue o caminho de sempre.
  const [chaveUsada, setChaveUsada] = useState(false);
  // Reabrindo com um QR antigo na tela: a pessoa pediu outro, então o campo da chave aparece.
  const [pediuChave, setPediuChave] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  // Falha ao criar/conectar (servidor fora do ar, webhook recusado) fica na
  // tela: toast some em segundos e o usuário ficava olhando um formulário mudo.
  const [erroConexao, setErroConexao] = useState<string | null>(null);

  const { data: status, isFetchedAfterMount } = useEvolutionStatus(instanceId, !!instanceId);
  const connected = status?.status === "connected";

  // No guia, conectou é o fim: o assistente mostra a conclusão (com o efeito) e o
  // próximo passo, sem um "Continuar" a mais. Uma vez só, mesmo com o pai
  // passando uma função nova a cada render.
  const aoConectar = useRef(onConnected);
  aoConectar.current = onConnected;
  const avisouConexao = useRef(false);
  useEffect(() => {
    // Só com o status lido agora, nunca o do cache de uma conexão antiga.
    if (!guiado || !connected || !isFetchedAfterMount || avisouConexao.current) return;
    avisouConexao.current = true;
    aoConectar.current();
  }, [guiado, connected, isFetchedAfterMount]);

  /**
   * O QR Code do WhatsApp vale poucos segundos. A Evolution gera um novo em
   * seguida e avisa por `QRCODE_UPDATED`, que o webhook grava em
   * `evolution_configs.qr_code` — e o poll de 4s já traz esse campo.
   *
   * A tela mostrava só o QR capturado na criação da instância. Quem ia pegar o
   * celular voltava para um código morto, escaneava, nada acontecia, e depois de
   * algumas tentativas a Evolution fechava o socket. Preferir sempre o do banco
   * faz o código na tela se renovar sozinho.
   */
  const qrAtual = status?.qr_code ?? qrCode;

  // `disconnected` aqui significa que a Evolution desistiu de parear e fechou o
  // socket. Continuar exibindo o QR seria mentir: ele não vale mais.
  const sessaoExpirada = !connected && status?.status === "disconnected";

  /**
   * Enquanto o pareamento não fecha, o CRM também PERGUNTA ao servidor, a cada
   * 10s, em vez de só esperar o webhook.
   *
   * Um `CONNECTION_UPDATE` perdido deixava a tela presa no QR com o número já
   * conectado do outro lado — sem nada que o usuário pudesse fazer. O poll do
   * banco (4s) continua sendo o caminho normal e rápido; isto é a rede de
   * segurança, e por isso o intervalo é bem maior.
   */
  useEffect(() => {
    if (!instanceId || connected) return;
    const id = setInterval(() => {
      sincronizar.mutate(instanceId);
    }, 10_000);
    return () => clearInterval(id);
    // `sincronizar` vem de useMutation e é estável entre renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instanceId, connected]);

  const credenciaisOk = !!form.server_url.trim() && !!form.api_key.trim();
  // O servidor digitado, ou o da instância reaberta (o formulário começa vazio).
  const servidor = form.server_url.trim() || instancia?.server_url || "";

  /** Normaliza o endereço no campo e guarda o que foi tirado, para a linha "Tirei o /manager". */
  const normalizarCampoUrl = () => {
    const ajuste = ajusteDaUrl(form.server_url);
    if (ajuste) setAjusteUrl(ajuste);
    setForm((f) => ({ ...f, server_url: normalizarServerUrl(f.server_url) }));
  };

  /**
   * Só depois de "Testar conexão" dar certo. Criar instância com chave errada
   * falhava dois passos depois, longe da causa; agora a chave é validada
   * contra o servidor antes de qualquer coisa.
   */
  const escolherModo = async (valor: Modo) => {
    if (!credenciaisOk) {
      toast.error("Informe a URL do servidor e a API key primeiro.");
      return;
    }
    if (!servidorOk) {
      toast.error("Teste a conexão primeiro: a chave precisa ser aceita pelo servidor.");
      return;
    }
    setModo(valor);
    // Se o teste de conexão já trouxe a lista, não busca de novo.
    if (valor === "existing" && instancias === null) await carregarInstancias();
  };

  const carregarInstancias = async () => {
    setErroServidor(null);
    try {
      const lista = await listar.mutateAsync({
        server_url: normalizarServerUrl(form.server_url),
        api_key: form.api_key.trim(),
      });
      setInstancias(lista);
      if (lista.length === 0) toast.info("Nenhuma instância encontrada nesse servidor.");
      return lista;
    } catch (error) {
      // NÃO marcar como lista vazia: a consulta falhou, e "0 instâncias" seria
      // uma afirmação sobre o servidor que ninguém verificou. O usuário lia
      // "0 instância(s) neste servidor" achando que o servidor estava vazio,
      // quando na verdade a chave tinha sido recusada.
      setInstancias(null);
      const msg = error instanceof Error ? error.message : "Falha ao listar instâncias.";
      setErroServidor(msg);
      toast.error(msg);
      return null;
    }
  };

  /**
   * Testa as credenciais antes de qualquer criação de instância.
   *
   * A listagem é o teste: se ela responde, a URL e a API key estão certas — e o
   * usuário já vê o que existe no servidor, em vez de descobrir só depois de
   * escolher "usar instância existente".
   */
  const testarConexao = async () => {
    if (!credenciaisOk) {
      toast.error("Informe a URL do servidor e a API key primeiro.");
      return;
    }
    normalizarCampoUrl();
    const lista = await carregarInstancias();
    if (!lista) {
      setServidorOk(false);
      return;
    }
    setServidorOk(true);
    toast.success(
      lista.length === 0
        ? "Servidor respondeu. Nenhuma instância criada ainda."
        : `Servidor respondeu: ${lista.length} instância(s) encontrada(s).`,
    );
  };

  const conectar = async (nome: string, modoEnvio: Modo) => {
    setAviso(null);
    setErroConexao(null);
    try {
      const result = await connect.mutateAsync({
        server_url: normalizarServerUrl(servidor),
        api_key: form.api_key.trim(),
        instance_name: nome,
        display_name: form.display_name.trim() || nome,
        mode: modoEnvio,
      });
      setInstanceId(result.instance_id);
      setQrCode(result.qr_code);
      setAviso(result.warning ?? null);
      if (reabrindo) setChaveUsada(true);
      // O código novo já está no banco: relê o status agora, sem esperar o próximo poll
      // (senão o "expirou" de antes fica na tela por alguns segundos).
      void queryClient.invalidateQueries({ queryKey: ["evolution-status", result.instance_id] });
      if (result.status === "connected") {
        toast.success("Instância já conectada.");
      } else if (result.warning) {
        toast.error("Webhook registrado, mas o servidor não gerou o QR Code.");
      } else {
        toast.success("Instância pronta. Escaneie o QR Code no WhatsApp.");
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Não foi possível conectar à Evolution.";
      setErroConexao(msg);
      toast.error(msg);
    }
  };

  const criarNova = () => {
    if (!form.instance_name.trim()) {
      toast.error("Informe o nome da nova instância.");
      return;
    }
    void conectar(form.instance_name.trim(), "create");
  };

  const tentarDeNovo = () => {
    // Reabrindo pelos Canais não houve escolha de modo: é a instância que já existe.
    const nome = modo === "existing"
      ? selecionada?.instance_name
      : modo === "create" ? form.instance_name.trim() : instancia?.instance_name;
    if (!nome) return;
    setQrCode(null);
    void conectar(nome, modo === "create" ? "create" : "existing");
  };

  const showQr = qrAtual && !connected && !sessaoExpirada;
  const travado = connect.isPending;
  const statusLido = status !== undefined;
  // Reabrindo sem código válido (sessão expirada ou sem QR no banco): gerar outro
  // pede a chave de novo, porque o navegador nunca lê a chave guardada. Com um QR
  // antigo na tela, o "Gerar QR novamente" abre o campo da chave (`pediuChave`).
  const pedeChave =
    reabrindo && !!instanceId && statusLido && !connected && !aviso && !chaveUsada && (!showQr || pediuChave);
  const semChave = !form.api_key.trim();

  // Em que passo do guia a pessoa está.
  const etapa = antes ? 0 : instanceId ? 3 : servidorOk ? 2 : 1;
  const fala =
    etapa === 1
      ? "O endereço e a chave do seu servidor. Eu testo os dois antes de seguir."
      : etapa === 2
        ? modo === "create"
          ? "Dê um nome para a instância. O nome de exibição é o que a equipe vê nas conversas."
          : modo === "existing"
            ? "Escolha a instância. Se ela já estiver conectada, entra direto."
            : "Servidor respondeu e a chave foi aceita. Agora, a instância: é o número dentro do servidor Evolution. Crie uma nova ou use uma que já existe lá."
        : connected
          ? "Pronto, o WhatsApp deste número está conectado. Clique em Continuar."
          : pedeChave
            ? "Para gerar um código novo, confirme a chave do servidor."
            : sessaoExpirada
              ? "O código parou de valer. Deixe o celular pronto e gere outro."
              : aviso
                ? "O servidor não gerou o código desta vez. Clique em Tentar de novo."
                : "Pegue o celular com este número e leia o código. Ele se renova sozinho aqui.";
  const topoDoGuia = guiado ? (
    <>
      <PassosDoGuia passos={PASSOS} atual={etapa} />
      {etapa > 0 && <FalaDaAssistente>{fala}</FalaDaAssistente>}
    </>
  ) : null;

  // No assistente, o "Voltar" do formulário volta ao "Antes de começar"; depois da instância, ao provedor.
  const voltar = guiado && !reabrindo && !instanceId ? () => setAntes(true) : onBack;
  const proximoPasso = erroServidor ? proximoPassoDoErro(erroServidor) : null;

  if (antes) {
    return (
      <div className={s.raiz} data-testid="evolution-antes">
        {topoDoGuia}
        <FalaDaAssistente>
          Este jeito usa o número que você já tem, lendo um QR Code com o celular. Antes, confira estas três coisas.
        </FalaDaAssistente>
        <AntesDeComecar
          itens={[
            { titulo: "Um servidor Evolution no ar", texto: "O endereço e a chave global. Quem instalou o servidor tem os dois." },
            { titulo: "O celular com o número", texto: "Com o WhatsApp aberto, para ler o QR Code." },
            {
              titulo: "Saber do risco",
              texto: "A conexão não é oficial. O WhatsApp pode bloquear o número, ainda mais se ele mandar muitas mensagens para quem não chamou.",
              risco: true,
            },
          ]}
        >
          Não tem servidor Evolution? A Zernio conecta o WhatsApp sem servidor, pela conexão oficial.
          {onTrocarParaZernio && (
            <>
              {" "}
              <button type="button" className={s.linkAcao} onClick={onTrocarParaZernio} data-testid="evolution-usar-zernio">
                Usar a Zernio
              </button>
            </>
          )}
        </AntesDeComecar>
        <div className={s.acoes} data-so-acao={onBack ? undefined : ""}>
          {onBack && (
            <Botao variante="contorno" onClick={onBack}>
              Voltar
            </Botao>
          )}
          <Botao onClick={() => setAntes(false)} data-testid="evolution-tenho-tudo">
            Tenho tudo, continuar
          </Botao>
        </div>
      </div>
    );
  }

  return (
    <div className={s.raiz}>
      {topoDoGuia}
      {instanceId ? (
        // Instância criada: as credenciais já cumpriram o papel e viram uma linha.
        <p className={`via-vista-entrar ${s.resumo}`} data-testid="evolution-credenciais-resumo">
          <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
          {reabrindo && !chaveUsada
            ? `Servidor ${servidor.replace(/^https?:\/\//, "")}${instancia?.instance_name ? ` · instância ${instancia.instance_name}` : ""}`
            : `Servidor ${servidor.replace(/^https?:\/\//, "")} · chave aceita`}
        </p>
      ) : (
        <div className={s.grade}>
          <div className={s.campo}>
            <div className={s.rotuloLinha}>
              <label htmlFor="server_url" className={s.rotulo}>URL do servidor Evolution</label>
              <OndeAcho aberta={onde.aberta("url")} onAlternar={() => onde.alternar("url")} controla="server_url_onde" />
            </div>
            {onde.aberta("url") && (
              <DicaOndeAcho id="server_url_onde">
                É o endereço que abre o painel da Evolution (o Manager), sem o <code>/manager</code> no fim. Ex.:{" "}
                <code>https://evolution.suaempresa.com</code>
              </DicaOndeAcho>
            )}
            <input
              id="server_url"
              className={s.entrada}
              placeholder="https://evolution.suaempresa.com"
              value={form.server_url}
              onChange={(e) => { setForm({ ...form, server_url: e.target.value }); setServidorOk(false); setModo(null); setAjusteUrl(null); }}
              onBlur={normalizarCampoUrl}
              disabled={!!instanceId}
              aria-describedby={[onde.aberta("url") && "server_url_onde", ajusteUrl && "server_url_ajustada"].filter(Boolean).join(" ") || undefined}
            />
            {ajusteUrl && (
              <p id="server_url_ajustada" className={s.ok} data-testid="evolution-url-ajustada">
                <CheckCircle2 className={s.iconeLinha} size={14} strokeWidth={2} aria-hidden="true" />
                {ajusteUrl === "manager"
                  ? "Tirei o /manager do fim. Aqui vai só o endereço do servidor."
                  : "Ajustei o endereço: aqui vai só o endereço do servidor."}
              </p>
            )}
          </div>
          <div className={s.campo}>
            <div className={s.rotuloLinha}>
              <label htmlFor="api_key" className={s.rotulo}>API Key</label>
              <OndeAcho aberta={onde.aberta("chave")} onAlternar={() => onde.alternar("chave")} controla="api_key_onde" />
            </div>
            {onde.aberta("chave") && <DicaOndeAcho id="api_key_onde">{DICA_ONDE_CHAVE}</DicaOndeAcho>}
            <div className={s.linhaCampo}>
              <input
                id="api_key"
                type="password"
                autoComplete="off"
                className={s.entrada}
                value={form.api_key}
                onChange={(e) => { setForm({ ...form, api_key: e.target.value }); setServidorOk(false); setModo(null); }}
                disabled={!!instanceId}
                aria-describedby={onde.aberta("chave") ? "api_key_onde api_key_ajuda" : "api_key_ajuda"}
                data-testid="evolution-api-key"
              />
              <Botao
                variante="contorno"
                onClick={testarConexao}
                disabled={!credenciaisOk || !!instanceId}
                carregando={listar.isPending}
                data-testid="evolution-test"
              >
                Testar conexão
              </Botao>
            </div>
            <p id="api_key_ajuda" className={s.dica}>
              A chave é a global do servidor, a mesma que abre o Manager.
            </p>
            <ApiKeyTutorialDialog service="evolution" />
            {servidorOk && !instanceId && instancias && (
              <p className={s.ok} data-testid="evolution-servidor-ok">
                <CheckCircle2 className={s.iconeLinha} size={14} strokeWidth={2} aria-hidden="true" />
                Chave aceita · {instancias.length} instância(s) neste servidor
              </p>
            )}
            {!servidorOk && !erroServidor && !instanceId && (
              <p className={s.dica}>Teste a conexão para validar a chave antes de seguir.</p>
            )}
            {erroServidor && !instanceId && (
              <p className={s.erroLinha} role="alert" data-testid="evolution-erro-servidor">
                <AlertTriangle className={s.iconeLinha} size={14} strokeWidth={2} aria-hidden="true" />
                <span>
                  {erroServidor}
                  {proximoPasso && (
                    <>
                      {" "}
                      <span data-testid="evolution-erro-proximo-passo">{proximoPasso}</span>
                    </>
                  )}
                </span>
              </p>
            )}
          </div>
        </div>
      )}

      {/* Escolha entre criar nova instância ou reaproveitar uma existente. */}
      {!instanceId && (
        <div className={s.opcoes} data-colunas="2">
          {([
            {
              valor: "create" as Modo,
              titulo: "Criar nova instância",
              descricao: "A plataforma cria a instância no seu servidor e gera o QR Code.",
              icone: PlusCircle,
            },
            {
              valor: "existing" as Modo,
              titulo: "Usar instância existente",
              // Depois do teste de conexão a contagem já é conhecida: dizer
              // quantas existem evita clicar para descobrir que não há nenhuma.
              descricao: instancias
                ? `${instancias.length} instância(s) neste servidor. Escolha uma para conectar ao CRM.`
                : "Escolha uma instância já criada no servidor e conecte ao CRM.",
              icone: ServerCog,
            },
          ]).map((opcao) => {
            const Icone = opcao.icone;
            const ativo = modo === opcao.valor;
            return (
              <button
                key={opcao.valor}
                type="button"
                onClick={() => escolherModo(opcao.valor)}
                // `disabled` de verdade: fica fechado até a chave ser aceita (a e2e confere).
                disabled={travado || !servidorOk}
                data-testid={`evolution-modo-${opcao.valor}`}
                className={s.opcao}
                aria-pressed={ativo}
              >
                <Icone size={20} strokeWidth={1.75} aria-hidden="true" />
                <span className={s.opcaoTitulo}>{opcao.titulo}</span>
                <span className={s.opcaoTexto}>{opcao.descricao}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Criar nova instância */}
      {!instanceId && modo === "create" && (
        <div className={s.grade} data-colunas="2">
          <div className={s.campo}>
            <label htmlFor="instance_name" className={s.rotulo}>Nome da instância</label>
            <input
              id="instance_name"
              className={s.entrada}
              placeholder="atendimento-principal"
              value={form.instance_name}
              onChange={(e) => setForm({ ...form, instance_name: e.target.value })}
            />
          </div>
          <div className={s.campo}>
            <label htmlFor="display_name" className={s.rotulo}>Nome de exibição (opcional)</label>
            <input
              id="display_name"
              className={s.entrada}
              placeholder="Atendimento Viver de IA"
              value={form.display_name}
              onChange={(e) => setForm({ ...form, display_name: e.target.value })}
            />
          </div>
        </div>
      )}

      {/* Listagem de instâncias existentes */}
      {!instanceId && modo === "existing" && (
        <div className={s.secao}>
          <div className={s.secaoTopo}>
            <p className={s.secaoTitulo}>Instâncias no servidor</p>
            <Botao
              variante="discreto"
              icone={<RefreshCw size={16} strokeWidth={1.75} />}
              onClick={() => void carregarInstancias()}
              carregando={listar.isPending}
            >
              Atualizar
            </Botao>
          </div>

          {listar.isPending && (
            <p className={s.espera}>
              <Giro tamanho={16} />
              Buscando instâncias…
            </p>
          )}

          {!listar.isPending && instancias?.length === 0 && (
            <p className={s.dica}>Nenhuma instância encontrada. Você pode criar uma nova acima.</p>
          )}

          {!listar.isPending &&
            instancias?.map((inst) => {
              const ativo = selecionada?.instance_name === inst.instance_name;
              return (
                <button
                  key={inst.instance_name}
                  type="button"
                  onClick={() => setSelecionada(inst)}
                  className={s.opcao}
                  data-linha=""
                  aria-pressed={ativo}
                >
                  <span className={s.opcaoTextos}>
                    <span className={s.opcaoTitulo}>{inst.instance_name}</span>
                    <span className={s.opcaoTexto}>
                      {ESTADO_LABEL[inst.state] ?? inst.state}
                      {inst.phone_number ? ` · ${inst.phone_number}` : ""}
                    </span>
                  </span>
                  {ativo && <CheckCircle2 className={s.opcaoMarca} size={20} strokeWidth={1.75} aria-hidden="true" />}
                </button>
              );
            })}
        </div>
      )}

      {/* Reabrindo sem código válido: a chave de novo, para gerar outro. */}
      {pedeChave && (
        <div className={s.campo} data-testid="evolution-confirmar-chave">
          <div className={s.rotuloLinha}>
            <label htmlFor="api_key" className={s.rotulo}>API Key</label>
            <OndeAcho aberta={onde.aberta("chave")} onAlternar={() => onde.alternar("chave")} controla="api_key_onde" />
          </div>
          {onde.aberta("chave") && <DicaOndeAcho id="api_key_onde">{DICA_ONDE_CHAVE}</DicaOndeAcho>}
          <input
            id="api_key"
            type="password"
            autoComplete="off"
            className={s.entrada}
            value={form.api_key}
            onChange={(e) => { setForm({ ...form, api_key: e.target.value }); setErroConexao(null); }}
            aria-describedby={[onde.aberta("chave") && "api_key_onde", !guiado && "api_key_confirmar"].filter(Boolean).join(" ") || undefined}
            data-testid="evolution-api-key"
          />
          {/* No assistente a fala já diz isto. */}
          {!guiado && (
            <p id="api_key_confirmar" className={s.dica}>
              Para gerar um código novo, confirme a chave do servidor.
            </p>
          )}
        </div>
      )}

      {/* Reabrindo, ainda lendo o estado da instância. */}
      {reabrindo && instanceId && !statusLido && (
        <p className={s.espera} role="status">
          <Giro tamanho={16} />
          Buscando o código da instância…
        </p>
      )}

      {erroConexao && (!instanceId || reabrindo) && (
        <div data-testid="evolution-erro-conexao">
          <Aviso tom="erro" titulo="Não foi possível conectar">
            {erroConexao}
          </Aviso>
        </div>
      )}

      {/* Aviso do servidor sem QR */}
      {aviso && !connected && (
        <Aviso
          tom="atencao"
          acao={
            <Botao variante="contorno" icone={<RefreshCw size={16} strokeWidth={1.75} />} onClick={tentarDeNovo} carregando={travado}>
              Tentar de novo
            </Botao>
          }
        >
          {aviso}
        </Aviso>
      )}

      {showQr && (
        <div className={`via-vista-entrar ${s.qr}`} data-testid="evolution-qr">
          <p className={s.qrTitulo}>
            <QrCode size={18} strokeWidth={1.75} aria-hidden="true" />
            Escaneie no WhatsApp
          </p>
          <ol className={s.qrPassos} aria-label="Como ler o código" data-testid="evolution-qr-passos">
            <li>No celular, abra o WhatsApp deste número.</li>
            <li>
              Toque em <strong>Configurações › Aparelhos conectados</strong>. No Android: os três pontinhos no alto ›
              Aparelhos conectados.
            </li>
            <li>
              Toque em <strong>Conectar um aparelho</strong> e aponte a câmera para o código.
            </li>
          </ol>
          {/* A Evolution devolve o QR como data URL ou base64 puro. */}
          <img
            src={qrAtual.startsWith("data:") ? qrAtual : `data:image/png;base64,${qrAtual}`}
            alt="QR Code para parear o WhatsApp"
            className={s.qrImagem}
          />
        </div>
      )}
      {showQr && (
        <EsperaAoVivo titulo="Esperando a leitura do código…" testId="evolution-espera-leitura">
          O código vale poucos segundos e se renova sozinho. Escaneie o que estiver na tela.
        </EsperaAoVivo>
      )}

      {sessaoExpirada && !pedeChave && (
        <div data-testid="evolution-qr-expirado">
          <Aviso
            tom="atencao"
            titulo="A sessão de pareamento expirou"
            acao={
              <Botao
                variante="contorno"
                icone={<RefreshCw size={16} strokeWidth={1.75} />}
                onClick={tentarDeNovo}
                carregando={travado}
                disabled={reabrindo && semChave}
              >
                Gerar QR novamente
              </Botao>
            }
          >
            O WhatsApp encerra a leitura depois de algumas tentativas sem escanear. Abra o WhatsApp
            no celular em Aparelhos conectados, deixe a câmera pronta e gere um código novo.
          </Aviso>
        </div>
      )}

      {connected && (
        <div className="via-vista-entrar" data-testid="evolution-conectado">
          <Aviso
            tom="sucesso"
            titulo="WhatsApp conectado"
            icone={<CheckCircle2 className="via-check-pop" size={20} strokeWidth={1.9} aria-hidden="true" />}
          >
            {status?.phone_number && (
              <span className={s.resumo}>
                <Smartphone size={14} strokeWidth={1.75} aria-hidden="true" />
                {status.phone_number}
              </span>
            )}
          </Aviso>
        </div>
      )}

      <div className={s.acoes} data-so-acao={voltar ? undefined : ""}>
        {voltar && (
          <Botao variante="contorno" onClick={voltar} disabled={travado}>
            Voltar
          </Botao>
        )}
        {instanceId && !connected && onLater && (
          <Botao variante="discreto" onClick={onLater} disabled={travado} data-testid="evolution-terminar-depois">
            {rotuloDepois}
          </Botao>
        )}
        {connected ? (
          <Botao onClick={onConnected}>Continuar</Botao>
        ) : instanceId ? (
          <Botao
            // Reabrindo sem código, gerar outro é a ação do passo; no resto, a alternativa ao QR na tela.
            variante={pedeChave ? "principal" : "contorno"}
            onClick={() => (reabrindo && semChave && !pedeChave ? setPediuChave(true) : tentarDeNovo())}
            carregando={travado}
            disabled={reabrindo && ((pedeChave && semChave) || (!instancia && !modo))}
            aria-describedby={pedeChave && !guiado ? "api_key_confirmar" : undefined}
            data-testid="evolution-gerar-qr"
          >
            Gerar QR novamente
          </Botao>
        ) : modo === "existing" ? (
          <Botao
            onClick={() => selecionada && conectar(selecionada.instance_name, "existing")}
            disabled={!selecionada}
            carregando={travado}
          >
            Conectar instância
          </Botao>
        ) : (
          <Botao onClick={criarNova} disabled={modo !== "create"} carregando={travado}>
            Criar e gerar QR
          </Botao>
        )}
      </div>
    </div>
  );
}
