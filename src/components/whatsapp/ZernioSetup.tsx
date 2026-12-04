import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, Camera, ExternalLink, Facebook, MessageCircle, MessageSquare, Music2, RefreshCw, Twitter,
} from "lucide-react";
import { AncoraBotao, Aviso, Botao, Estado, type Classes } from "@/components/via";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import {
  useConnectZernioChannel, useSaveZernioConfig, useZernioAccounts, useZernioConfig,
} from "@/hooks/useZernioConfig";
import { contaZernioConectada, nomeDaPlataforma, ouvirConexaoZernio } from "@/lib/conexaoZernio";
import {
  AntesDeComecar, DicaOndeAcho, EsperaAoVivo, FalaDaAssistente, OndeAcho, PassosDoGuia,
} from "./guia/Guia";
import { useOndeAcho } from "./guia/useOndeAcho";
import estilos from "./Conexao.module.css";

const s = estilos as Classes<
  | "raiz" | "grade" | "campo" | "rotulo" | "entrada" | "dica" | "erroLinha" | "iconeLinha" | "secaoTopo"
  | "secaoTextos" | "secaoTitulo" | "canais" | "canal" | "canalNome" | "acoes" | "acoesGrupo" | "rotuloLinha"
  | "bloco" | "linhaDica"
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
}

/** Os passos do guia da Zernio, na ordem das sub-etapas. */
const PASSOS = ["Antes de começar", "Chave da Zernio", "Canais"] as const;
type Sub = "antes" | "config" | "channels";
const INDICE: Record<Sub, number> = { antes: 0, config: 1, channels: 2 };

/**
 * Canais que o Zernio conecta pelo login OAuth (GET /v1/connect/{platform}) E
 * entrega no inbox — os dois juntos, senão o botão não leva a lugar nenhum.
 * Telegram e Bluesky usam outra rota de conexão no Zernio (não o OAuth) e
 * YouTube/Threads não entregam mensagens no inbox: ficam de fora até terem o
 * fluxo próprio. Nomes de plataforma como o Zernio usa.
 */
const CHANNELS: { platform: string; label: string; icon: typeof MessageCircle }[] = [
  { platform: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { platform: "instagram", label: "Instagram Direct", icon: Camera },
  { platform: "facebook", label: "Facebook Messenger", icon: Facebook },
  { platform: "twitter", label: "X (Twitter)", icon: Twitter },
  { platform: "tiktok", label: "TikTok", icon: Music2 },
  { platform: "reddit", label: "Reddit", icon: MessageSquare },
];

/**
 * Enquanto a URL do login não chega, a aba recém-aberta mostra que está
 * trabalhando em vez de ficar em branco (about:blank é da mesma origem, dá
 * para escrever nela). Falhar aqui não é problema: a aba segue vazia.
 */
function mostrarEspera(janela: Window, label: string) {
  try {
    const nome = label.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
    const doc = janela.document;
    doc.open();
    doc.write(
      `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Conectando ao Zernio…</title>` +
      `<style>html,body{height:100%;margin:0;background:#fff;color:#0A1F3B;font:15px/1.5 Geist,-apple-system,"Segoe UI",sans-serif}` +
      `main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:24px}` +
      `img{height:28px}p{margin:0;color:#5b6676}.s{width:28px;height:28px;border-radius:50%;border:2px solid rgba(10,31,59,.15);border-top-color:#0A1F3B;animation:g .9s linear infinite}@keyframes g{to{transform:rotate(360deg)}}</style></head>` +
      `<body><main><img src="${window.location.origin}/brand/logo.svg" alt="Viver de IA"><span class="s"></span><p>Abrindo o login do Zernio para conectar o ${nome}…</p></main></body></html>`,
    );
    doc.close();
  } catch { /* sem acesso ao documento: a aba fica em branco até a URL chegar */ }
}

/**
 * Passo de configuração do Zernio: credenciais (api_key + profile_id) e, em
 * seguida, a conexão de canais via OAuth. Multicanal — o mesmo provedor atende
 * WhatsApp, Instagram, Telegram e outros.
 */
export function ZernioSetup({ onConnected, onBack, guiado = false }: Props) {
  const { data: existing } = useZernioConfig();
  const saveConfig = useSaveZernioConfig();
  const connectChannel = useConnectZernioChannel();
  const onde = useOndeAcho();

  const [form, setForm] = useState({ api_key: "", profile_id: "" });
  // "Antes de começar" só no assistente e só para quem ainda não tem a Zernio salva.
  const [sub, setSub] = useState<Sub>(existing ? "channels" : guiado ? "antes" : "config");
  // Erro de credencial fica na tela: toast some em segundos e a pessoa ficava
  // olhando um formulário mudo sem saber se a chave foi aceita.
  const [erro, setErro] = useState<string | null>(null);
  // A aba do login aberta: a tela diz que está esperando, em vez de ficar parada
  // com o mesmo "Conectar" de antes. Some quando a aba avisa ou a conta aparece.
  const [esperando, setEsperando] = useState<string | null>(null);
  // O navegador bloqueou a aba: guardamos a URL e a pessoa abre pelo próprio clique.
  // (Antes a página inteira ia embora para o login, e a pessoa perdia esta tela.)
  const [abaBloqueada, setAbaBloqueada] = useState<{ platform: string; url: string } | null>(null);
  // O login voltou sem conectar: o motivo fica na tela, não só no toast.
  const [falhou, setFalhou] = useState<string | null>(null);

  // Contas conectadas (só busca quando já estamos na etapa de canais).
  const { data: accounts, isFetching, refetch, error: erroContas } = useZernioAccounts(sub === "channels");
  // Conectado de verdade: canal de atendimento (não conta só de publicação),
  // ativo e sem pedido de reconexão. Só isso libera o "Continuar": a chave
  // aceita sozinha não conecta canal nenhum, e antes o botão levava ao
  // "conectado" do onboarding sem número nenhum.
  const conectadas = useMemo(() => (accounts ?? []).filter(contaZernioConectada), [accounts]);
  const connectedByPlatform = useMemo(() => new Set(conectadas.map((a) => a.platform)), [conectadas]);
  // Conectadas por outro caminho e que a grade não mostra (Telegram, Bluesky…):
  // aparecem numa linha, para o "Continuar" liberado ter motivo à vista.
  const foraDaGrade = useMemo(
    () => [...new Set(conectadas.filter((a) => !CHANNELS.some((c) => c.platform === a.platform)).map((a) => nomeDaPlataforma(a.platform)))],
    [conectadas],
  );
  const reconectar = useMemo(
    () => new Set((accounts ?? []).filter((a) => a.needsReconnection).map((a) => a.platform)),
    [accounts],
  );
  // A conta apareceu na lista: o login terminou, mesmo que o aviso da aba não tenha chegado.
  const esperandoAgora = esperando && !connectedByPlatform.has(esperando) ? esperando : null;
  const buscando = accounts === undefined && !erroContas;
  const semCanal = conectadas.length === 0;
  // O motivo do "Continuar" desligado, ligado ao botão pelo aria-describedby.
  const motivo = erroContas ? "zernio-erro-contas" : buscando ? "zernio-buscando" : semCanal ? "zernio-falta-canal" : undefined;

  const handleSave = async () => {
    if (!form.api_key.trim() || !form.profile_id.trim()) {
      toast.error("Informe a API Key e o Profile ID do Zernio.");
      return;
    }
    setErro(null);
    try {
      const r = await saveConfig.mutateAsync({ api_key: form.api_key.trim(), profile_id: form.profile_id.trim() });
      toast.success(r.contas > 0 ? `Chave aceita: ${r.contas} conta(s) nesse perfil. Agora ative os canais.` : "Chave aceita. Agora conecte os canais.");
      setSub("channels");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Não foi possível verificar a chave no Zernio.";
      setErro(msg);
      toast.error(msg);
    }
  };

  const handleConnectChannel = async (platform: string, label: string) => {
    setFalhou(null);
    setAbaBloqueada(null);
    // A aba é aberta NO clique (antes do await): depois de uma chamada de rede
    // o navegador já não considera o gesto do usuário e bloqueia o popup
    // (Safari, Chrome estrito). Com o handle em mãos, só apontamos a URL.
    const janela = window.open("", "_blank");
    if (janela) mostrarEspera(janela, label);
    try {
      const url = await connectChannel.mutateAsync(platform);
      if (janela) {
        // Primeiro a URL, depois soltar o opener. Na ordem inversa o Chrome
        // recusa a navegação quando o app roda num iframe com sandbox (o
        // preview do Lovable): "is not the popup's opener" — e a aba ficava
        // em about:blank. Soltar o opener depois ainda vale: a página do
        // login não chega a ver `window.opener`.
        janela.location.href = url;
        try { janela.opener = null; } catch { /* alguns navegadores não deixam; segue */ }
        setEsperando(platform);
        toast.info(`Abrimos a autorização do ${label} em outra aba. Quando terminar, ela avisa aqui sozinha.`);
      } else {
        // Popup bloqueado: a URL fica guardada e a pessoa abre a aba pelo
        // próprio clique no aviso (um gesto novo, que o navegador deixa).
        setAbaBloqueada({ platform, url });
      }
    } catch (error) {
      try { janela?.close(); } catch { /* já fechada ou fora do nosso alcance */ }
      toast.error(error instanceof Error ? error.message : `Não foi possível conectar o ${label}.`);
    }
  };

  /** O clique no aviso da aba bloqueada abre a aba (gesto do usuário); se nem assim, a própria aba vai ao login. */
  const abrirAbaBloqueada = () => {
    if (!abaBloqueada) return;
    const janela = window.open(abaBloqueada.url, "_blank");
    if (!janela) {
      window.location.assign(abaBloqueada.url);
      return;
    }
    try { janela.opener = null; } catch { /* alguns navegadores não deixam; segue */ }
    setEsperando(abaBloqueada.platform);
    setAbaBloqueada(null);
  };

  // A aba do login avisa quando termina (BroadcastChannel, ver
  // src/lib/conexaoZernio.ts): a lista atualiza sem a pessoa clicar em nada.
  useEffect(() => {
    if (sub !== "channels") return;
    return ouvirConexaoZernio((r) => {
      const nome = nomeDaPlataforma(r.platform);
      setEsperando(null);
      if (r.ok) {
        setFalhou(null);
        toast.success(`${nome} conectado${r.username ? ` (${r.username})` : ""}.`);
      } else {
        setFalhou(r.platform);
        toast.error(r.mensagem ? `${nome}: ${r.mensagem}` : `O Zernio não conectou o ${nome}.`);
      }
      void refetch();
    });
  }, [sub, refetch]);

  // A config chega depois do primeiro render: quem já tem Zernio salvo cai
  // direto nos canais (o useState inicial só vale no mount).
  useEffect(() => {
    if (existing?.id) setSub("channels");
  }, [existing?.id]);

  // O topo do guia em cada sub-etapa: a barra de passos e a fala da assistente.
  const topoDoGuia = (fala: string) =>
    guiado ? (
      <>
        <PassosDoGuia passos={PASSOS} atual={INDICE[sub]} />
        <FalaDaAssistente>{fala}</FalaDaAssistente>
      </>
    ) : null;

  if (sub === "antes") {
    return (
      <div className={s.raiz} data-testid="zernio-antes">
        {topoDoGuia("Com a Zernio, você conecta o WhatsApp e outras redes sem servidor e sem mexer no painel da Meta. Antes, confira estas duas coisas.")}
        <AntesDeComecar
          itens={[
            { titulo: "Uma conta na Zernio", texto: "É de lá que vem a chave que liga o Flow CRM à Zernio." },
            {
              titulo: "Acesso à conta que vai atender",
              texto: "O WhatsApp Business da empresa, o Instagram… Você entra nela numa janela da Zernio, sem copiar nada.",
            },
          ]}
        />
        <div className={s.acoes} data-so-acao={onBack ? undefined : ""}>
          {onBack && (
            <Botao variante="contorno" onClick={onBack}>
              Voltar
            </Botao>
          )}
          <div className={s.acoesGrupo}>
            <AncoraBotao
              variante="contorno"
              href="https://zernio.com"
              externo
              iconeDepois={<ExternalLink size={16} strokeWidth={1.75} />}
              data-testid="zernio-criar-conta"
            >
              Criar conta na Zernio
            </AncoraBotao>
            <Botao onClick={() => setSub("config")} data-testid="zernio-tenho-conta">
              Tenho a conta, continuar
            </Botao>
          </div>
        </div>
      </div>
    );
  }

  if (sub === "config") {
    // No assistente, o "Voltar" das credenciais volta ao "Antes de começar" (quem ainda não tem a Zernio salva).
    const voltar = guiado && !existing ? () => setSub("antes") : onBack;
    return (
      <div className={s.raiz}>
        {topoDoGuia("Cole a chave e o Profile ID do painel da Zernio. Cada campo tem um “Onde acho?”.")}
        <ApiKeyTutorialDialog service="zernio" />
        <div className={s.grade}>
          <div className={s.campo}>
            <div className={s.rotuloLinha}>
              <label htmlFor="zernio_api_key" className={s.rotulo}>API Key do Zernio</label>
              <OndeAcho aberta={onde.aberta("chave")} onAlternar={() => onde.alternar("chave")} controla="zernio_api_key_onde" />
            </div>
            {onde.aberta("chave") && (
              <DicaOndeAcho id="zernio_api_key_onde">
                No painel da Zernio, abra Dashboard › API Keys e crie uma chave completa (começa com <code>sk_</code>).
                Se for restrita (<code>zrk_</code>), ela precisa dos grupos accounts, webhooks e messages.
              </DicaOndeAcho>
            )}
            <input
              id="zernio_api_key"
              className={s.entrada}
              type="password"
              autoComplete="off"
              placeholder="sk_…"
              value={form.api_key}
              onChange={(e) => { setForm({ ...form, api_key: e.target.value }); setErro(null); }}
              aria-describedby={onde.aberta("chave") ? "zernio_api_key_onde" : undefined}
              data-testid="zernio-api-key"
            />
          </div>
          <div className={s.campo}>
            <div className={s.rotuloLinha}>
              <label htmlFor="zernio_profile_id" className={s.rotulo}>Profile ID</label>
              <OndeAcho aberta={onde.aberta("perfil")} onAlternar={() => onde.alternar("perfil")} controla="zernio_profile_id_onde" />
            </div>
            {onde.aberta("perfil") && (
              <DicaOndeAcho id="zernio_profile_id_onde">
                Em Dashboard › Profiles, copie o <code>_id</code> do perfil que vai atender. São 24 letras e números.
              </DicaOndeAcho>
            )}
            <input
              id="zernio_profile_id"
              className={s.entrada}
              placeholder="ID do perfil no Zernio"
              value={form.profile_id}
              onChange={(e) => { setForm({ ...form, profile_id: e.target.value }); setErro(null); }}
              aria-describedby={onde.aberta("perfil") ? "zernio_profile_id_onde zernio_profile_id_ajuda" : "zernio_profile_id_ajuda"}
              data-testid="zernio-profile-id"
            />
            <p id="zernio_profile_id_ajuda" className={s.dica}>
              A chave é testada no Zernio antes de ser guardada.
            </p>
          </div>
        </div>
        {erro && (
          <div data-testid="zernio-erro">
            <Aviso tom="erro" titulo="A chave não foi aceita">
              {erro}
            </Aviso>
          </div>
        )}
        <div className={s.acoes} data-so-acao={voltar ? undefined : ""}>
          {voltar && (
            <Botao variante="contorno" onClick={voltar} disabled={saveConfig.isPending}>
              Voltar
            </Botao>
          )}
          <Botao onClick={handleSave} carregando={saveConfig.isPending} data-testid="zernio-verify">
            Verificar e conectar
          </Botao>
        </div>
      </div>
    );
  }

  const nomeEsperando = esperandoAgora ? nomeDaPlataforma(esperandoAgora) : null;
  const rotuloEsperando = CHANNELS.find((c) => c.platform === esperandoAgora)?.label ?? nomeEsperando ?? "";
  const falaDosCanais = nomeEsperando
    ? `Entre na conta do ${nomeEsperando} na aba da Zernio. Quando terminar, esta tela muda sozinha.`
    : conectadas.length > 0
      ? "Pronto. Quer ligar mais um canal?"
      : "Agora, o canal. Comece pelo WhatsApp: abre uma aba da Zernio, você entra na conta e volta para cá.";

  return (
    <div className={s.raiz}>
      {topoDoGuia(falaDosCanais)}
      <div className={s.secaoTopo}>
        <div className={s.secaoTextos}>
          <p className={s.secaoTitulo}>Selecione os canais que deseja ativar</p>
          <p className={s.dica}>
            Cada canal abre o login do Zernio em outra aba. Quando terminar, ela avisa aqui. Dá para
            conectar outros depois.
          </p>
        </div>
        <Botao
          variante="discreto"
          icone={<RefreshCw size={16} strokeWidth={1.75} />}
          onClick={() => void refetch()}
          carregando={isFetching}
        >
          Atualizar
        </Botao>
      </div>

      <ul className={s.canais} aria-label="Canais do Zernio">
        {CHANNELS.map(({ platform, label, icon: Icon }) => {
          const connected = connectedByPlatform.has(platform);
          return (
            <li key={platform} className={s.canal} data-testid={`zernio-canal-${platform}`}>
              <span className={s.canalNome}>
                <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                {label}
              </span>
              {connected ? (
                <Estado tom="sucesso" tamanho="meta" rotulo="Conectado" />
              ) : esperandoAgora === platform ? (
                <Estado tom="atencao" tamanho="meta" rotulo="Esperando o login" />
              ) : (
                <Botao
                  variante="contorno"
                  icone={<ExternalLink size={16} strokeWidth={1.75} />}
                  onClick={() => handleConnectChannel(platform, label)}
                  disabled={connectChannel.isPending}
                >
                  {reconectar.has(platform) ? "Reconectar" : "Conectar"}
                </Botao>
              )}
            </li>
          );
        })}
      </ul>

      {esperandoAgora && nomeEsperando && (
        <>
          <EsperaAoVivo titulo={`Esperando você entrar na conta do ${nomeEsperando}…`} testId="zernio-espera-login">
            Quando o login terminar na outra aba, esta tela muda sozinha.
          </EsperaAoVivo>
          <div className={`${s.dica} ${s.linhaDica}`}>
            A aba não abriu?
            <Botao
              variante="discreto"
              tamanho="compacto"
              onClick={() => handleConnectChannel(esperandoAgora, rotuloEsperando)}
              carregando={connectChannel.isPending}
              data-testid="zernio-abrir-de-novo"
            >
              Abrir de novo
            </Botao>
          </div>
        </>
      )}

      {abaBloqueada && (
        <div data-testid="zernio-aba-bloqueada">
          <Aviso
            tom="atencao"
            titulo="O navegador bloqueou a aba da Zernio"
            acao={
              <Botao variante="contorno" icone={<ExternalLink size={16} strokeWidth={1.75} />} onClick={abrirAbaBloqueada}>
                Abrir a aba da Zernio
              </Botao>
            }
          >
            Clique no botão abaixo: a aba abre pelo seu clique.
          </Aviso>
        </div>
      )}

      {falhou && !connectedByPlatform.has(falhou) && (
        <div data-testid="zernio-falha-login">
          <Aviso tom="erro" titulo={`A Zernio não conectou o ${nomeDaPlataforma(falhou)}`}>
            O login foi cancelado ou a conta não deu a permissão. Clique em Conectar de novo e, na aba da
            Zernio, autorize tudo o que ela pedir.
          </Aviso>
        </div>
      )}

      <div className={s.bloco} data-testid="zernio-o-que-acontece">
        <p className={s.dica}>
          <strong>O que acontece na aba da Zernio:</strong> você entra na conta da rede, escolhe o número ou
          a conta que vai atender e autoriza. Depois, é só voltar para esta aba.
        </p>
      </div>
      <p className={s.dica} data-testid="zernio-outros-canais">
        Telegram e Bluesky usam outro tipo de conexão no Zernio e entram em breve.
      </p>

      {foraDaGrade.length > 0 && (
        <p className={s.dica} data-testid="zernio-fora-da-grade">
          Também conectado no Zernio: {foraDaGrade.join(", ")}.
        </p>
      )}
      {/* Os motivos do "Continuar" desligado ficam em linha: são a descrição do botão
          (aria-describedby), não um aviso à parte. */}
      {motivo === "zernio-erro-contas" && (
        <p id="zernio-erro-contas" role="alert" className={s.erroLinha} data-testid="zernio-erro-contas">
          <AlertTriangle className={s.iconeLinha} size={14} strokeWidth={2} aria-hidden="true" />
          <span>
            {erroContas instanceof Error && erroContas.message ? erroContas.message : "Não deu para ver os canais conectados agora."}{" "}
            Clique em Atualizar, ou em Voltar para trocar a chave.
          </span>
        </p>
      )}
      {motivo === "zernio-buscando" && (
        <p id="zernio-buscando" className={s.dica} data-testid="zernio-buscando">
          Buscando os canais conectados…
        </p>
      )}
      {motivo === "zernio-falta-canal" && (
        <p id="zernio-falta-canal" className={s.dica} data-testid="zernio-falta-canal">
          Conecte pelo menos um canal para continuar. Já conectou? Clique em Atualizar.
        </p>
      )}

      <div className={s.acoes}>
        <Botao variante="contorno" onClick={() => setSub("config")}>
          Voltar
        </Botao>
        <Botao
          onClick={onConnected}
          disabled={semCanal}
          aria-describedby={motivo}
          data-testid="zernio-continuar"
        >
          Continuar
        </Botao>
      </div>
    </div>
  );
}
