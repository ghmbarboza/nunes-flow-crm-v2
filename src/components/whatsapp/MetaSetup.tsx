import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Copy, ExternalLink } from "lucide-react";
import { AncoraBotao, Aviso, Botao, BotaoIcone, Esqueleto, Estado, Recolhivel, Simbolo, type Classes } from "@/components/via";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import {
  AntesDeComecar, DicaOndeAcho, EsperaAoVivo, FalaDaAssistente, OndeAcho, PassosDoGuia,
} from "@/components/whatsapp/guia/Guia";
import { useOndeAcho } from "@/components/whatsapp/guia/useOndeAcho";
import { useMetaPendente, usePrimeiraMensagem, useVerifyMeta, useWebhookDaMeta } from "@/hooks/useWhatsAppConfig";
import estilos from "./Conexao.module.css";
import estilosMeta from "./MetaSetup.module.css";

const s = estilos as Classes<
  "raiz" | "grade" | "inteiro" | "campo" | "rotulo" | "rotuloLinha" | "entrada" | "dica" | "bloco" | "secaoTitulo" | "copiar" | "codigo" | "acoes" | "avisoTexto"
>;
const m = estilosMeta as Classes<
  | "naMeta" | "sub" | "termo" | "abrir" | "ajuda" | "erroItem" | "conclusao" | "conclusaoTextos" | "conclusaoTitulo"
  | "conclusaoTexto" | "botoes" | "numero" | "numeroValor" | "bolha" | "depois"
>;

interface Props {
  /**
   * A conexão terminou de verdade: a Meta confirmou o webhook (e, no guia, o teste foi
   * feito ou pulado). `primeiraMensagem`: o texto que chegou no teste, para a conclusão.
   */
  onConnected: (info?: { primeiraMensagem?: string | null }) => void;
  /** Sem `onBack` não há botão "Voltar" nos dados: quem envolve a tela (o setup) já oferece a troca. */
  onBack?: () => void;
  /**
   * Guia completo (assistente "Configurar WhatsApp", em Canais e nas Conversas): passos,
   * fala da assistente, "Antes de começar" e o teste da primeira mensagem. Sem ele (o
   * onboarding), só os dados e o webhook.
   */
  guiado?: boolean;
  /** "Vou terminar depois" no passo do webhook: a pessoa sai e volta pelo aviso de Canais. */
  onLater?: () => void;
  rotuloDepois?: string;
  /** A saída do "Antes de começar" para quem não tem a conta verificada na Meta. */
  onTrocarParaZernio?: () => void;
}

type Passo = "antes" | "dados" | "webhook" | "confirmado" | "teste";

const PASSOS_GUIADO = ["Antes de começar", "Dados da conta", "Webhook na Meta", "Teste"] as const;
const PASSOS_CURTO = ["Dados da conta", "Webhook na Meta"] as const;
const INDICE_GUIADO: Record<Passo, number> = { antes: 0, dados: 1, webhook: 2, confirmado: 3, teste: 3 };
const INDICE_CURTO: Partial<Record<Passo, number>> = { dados: 0, webhook: 1 };

/** Depois disto sem a Meta confirmar, a ajuda com os erros comuns abre sozinha. */
export const ESPERA_ANTES_DA_AJUDA_MS = 60_000;

const PAINEL_DA_META = "https://developers.facebook.com/apps";
const ID_AJUDA_WEBHOOK = "meta-ajuda-webhook";
/** Folga do teste da primeira mensagem contra a diferença de relógio entre o navegador e o servidor. */
const FOLGA_DO_RELOGIO_MS = 2 * 60_000;

/** URL pública do webhook que o usuário cola no painel da Meta. */
function webhookUrl() {
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, "") ?? "";
  return base ? `${base}/functions/v1/meta-webhook` : "/functions/v1/meta-webhook";
}

async function copiar(texto: string, sucesso: string) {
  // Clipboard pode ser negado (permissão, iframe): sem o catch o clique vira
  // exceção não tratada.
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(sucesso);
  } catch {
    toast.error("Não foi possível copiar automaticamente. Selecione o texto e copie à mão.");
  }
}

/** Liga um relógio enquanto `ativo` e diz quando ele passou de `ms`. Zera ao desligar. */
function usePassouDe(ativo: boolean, ms: number) {
  const [passou, setPassou] = useState(false);
  useEffect(() => {
    if (!ativo) {
      setPassou(false);
      return;
    }
    const t = setTimeout(() => setPassou(true), ms);
    return () => clearTimeout(t);
  }, [ativo, ms]);
  return passou;
}

interface ContaVerificada {
  id: string;
  phone_number: string | null;
  verify_token: string;
}

/**
 * A conexão pela API oficial da Meta.
 *
 * Até 26/11/2026 o "Verificar conta" virava "Continuar" e o onboarding dizia
 * "Tudo certo, WhatsApp conectado", com a Meta ainda sem confirmar o webhook:
 * nenhuma mensagem chegava e Canais ficava em "Aguardando pareamento", sem
 * caminho. Agora a conexão só termina quando a Meta confirma
 * (`meta_configs.webhook_verified`): depois dos dados vem o passo do webhook,
 * com a URL e o token sempre à vista, o caminho no painel da Meta e a espera ao
 * vivo. Quem sai no meio volta direto a este passo (a conta pendente é lida do
 * banco, com o token salvo nela).
 */
export function MetaSetup({ onConnected: aoConectar, onBack, guiado = false, onLater, rotuloDepois = "Vou terminar depois", onTrocarParaZernio }: Props) {
  // Quem envolve passa uma função nova a cada render; a conexão termina uma vez só
  // (no onboarding, terminar grava a etapa e abre o sucesso).
  const aoConectarRef = useRef(aoConectar);
  aoConectarRef.current = aoConectar;
  const terminou = useRef(false);
  const onConnected = useCallback((info?: { primeiraMensagem?: string | null }) => {
    if (terminou.current) return;
    terminou.current = true;
    aoConectarRef.current(info);
  }, []);
  const verify = useVerifyMeta();
  const pendente = useMetaPendente();
  const onde = useOndeAcho();
  const [passo, setPasso] = useState<Passo | null>(null);
  const [conta, setConta] = useState<ContaVerificada | null>(null);
  const [form, setForm] = useState({
    phone_number_id: "",
    business_account_id: "",
    access_token: "",
    app_secret: "",
    display_name: "",
  });
  // A recusa da Meta fica na tela, com a mensagem da Graph API (toast some em segundos).
  const [erro, setErro] = useState<string | null>(null);
  const [desde, setDesde] = useState<string | null>(null);
  const editar = (patch: Partial<typeof form>) => { setForm({ ...form, ...patch }); setErro(null); };

  // O começo é decidido uma vez, quando a leitura da conta pendente chega: com uma
  // conta verificada esperando o webhook, o guia volta direto a esse passo.
  useEffect(() => {
    // Espera a leitura de agora (não a guardada): `isFetching` cobre a releitura ao abrir.
    if (passo !== null || pendente.isLoading || pendente.isFetching) return;
    const p = pendente.data;
    if (p?.webhook_verify_token) {
      setConta({ id: p.id, phone_number: p.phone_number, verify_token: p.webhook_verify_token });
      setPasso("webhook");
    } else {
      setPasso(guiado ? "antes" : "dados");
    }
  }, [passo, pendente.isLoading, pendente.isFetching, pendente.data, guiado]);

  const esperandoWebhook = passo === "webhook" && !!conta;
  const webhook = useWebhookDaMeta(conta?.id ?? null, esperandoWebhook);
  const demorouWebhook = usePassouDe(esperandoWebhook && !webhook.confirmou, ESPERA_ANTES_DA_AJUDA_MS);
  const mensagem = usePrimeiraMensagem(conta?.id ?? null, passo === "teste" ? desde : null);
  const demorouTeste = usePassouDe(passo === "teste" && !mensagem, ESPERA_ANTES_DA_AJUDA_MS);

  // A Meta confirmou: no onboarding a conexão termina aqui; no guia, vem o teste.
  useEffect(() => {
    if (!esperandoWebhook || !webhook.confirmou) return;
    if (guiado) setPasso("confirmado");
    else onConnected();
  }, [esperandoWebhook, webhook.confirmou, guiado, onConnected]);

  // A primeira mensagem chegou: é o fim. A conclusão do assistente mostra o que chegou.
  useEffect(() => {
    if (passo === "teste" && mensagem) onConnected({ primeiraMensagem: mensagem.content ?? null });
  }, [passo, mensagem, onConnected]);

  const handleVerify = async () => {
    if (
      !form.phone_number_id.trim() || !form.business_account_id.trim() ||
      !form.access_token.trim() || !form.app_secret.trim()
    ) {
      toast.error("Preencha phone number ID, business account ID, access token e App Secret.");
      return;
    }
    setErro(null);
    try {
      const result = await verify.mutateAsync({
        phone_number_id: form.phone_number_id.trim(),
        business_account_id: form.business_account_id.trim(),
        access_token: form.access_token.trim(),
        app_secret: form.app_secret.trim(),
        display_name: form.display_name.trim() || undefined,
      });
      setConta({ id: result.instance_id, phone_number: result.phone_number, verify_token: result.webhook_verify_token });
      // Conta que já tinha o webhook confirmado (troca de token, por exemplo): não há o que esperar.
      if (result.webhook_verified) {
        toast.success("Conta Meta verificada.");
        if (guiado) setPasso("confirmado");
        else onConnected();
        return;
      }
      toast.success("Conta Meta verificada. Falta cadastrar o webhook no painel da Meta.");
      setPasso("webhook");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Não foi possível verificar a conta Meta.";
      setErro(msg);
      toast.error(msg);
    }
  };

  const fazerTeste = () => {
    // Uma folga de 2 minutos: o relógio do navegador pode estar adiantado em relação
    // ao do servidor, e aí a mensagem nunca "chegaria depois" do clique.
    setDesde(new Date(Date.now() - FOLGA_DO_RELOGIO_MS).toISOString());
    setPasso("teste");
  };

  // A ajuda abre sozinha depois de 1 minuto sem a Meta confirmar. Abre o <details> que
  // já está na tela (em vez de montar outro), para o foco de quem está nele não se perder.
  useEffect(() => {
    if (!demorouWebhook) return;
    const ajuda = document.getElementById(ID_AJUDA_WEBHOOK);
    if (ajuda instanceof HTMLDetailsElement) ajuda.open = true;
  }, [demorouWebhook]);

  if (passo === null) {
    return (
      <div className={s.raiz} role="status" aria-label="Carregando a conexão" data-testid="meta-carregando">
        <Esqueleto forma="bloco" altura={160} />
      </div>
    );
  }

  const passos = guiado ? PASSOS_GUIADO : PASSOS_CURTO;
  const indice = guiado ? INDICE_GUIADO[passo] : INDICE_CURTO[passo];
  const barra = indice !== undefined && (guiado || passo === "webhook") ? <PassosDoGuia passos={passos} atual={indice} /> : null;

  /** Um campo da Meta: rótulo (com o "Onde acho?" quando há), entrada e a dica ligada a ela. */
  const campo = (
    chave: keyof typeof form,
    rotulo: string,
    extra: { inteiro?: boolean; senha?: boolean; testid?: string; placeholder?: string; dica?: string; ondeAcho?: string } = {},
  ) => {
    const idOnde = `${chave}_onde`;
    const descritores = [extra.dica ? `${chave}_ajuda` : null, extra.ondeAcho && onde.aberta(chave) ? idOnde : null].filter(Boolean).join(" ");
    return (
      <div className={extra.inteiro ? `${s.campo} ${s.inteiro}` : s.campo}>
        <div className={s.rotuloLinha}>
          <label htmlFor={chave} className={s.rotulo}>
            {rotulo}
          </label>
          {extra.ondeAcho && <OndeAcho aberta={onde.aberta(chave)} onAlternar={() => onde.alternar(chave)} controla={idOnde} />}
        </div>
        <input
          id={chave}
          className={s.entrada}
          type={extra.senha ? "password" : "text"}
          autoComplete={extra.senha ? "off" : undefined}
          placeholder={extra.placeholder}
          value={form[chave]}
          onChange={(e) => editar({ [chave]: e.target.value })}
          aria-describedby={descritores || undefined}
          data-testid={extra.testid}
        />
        {extra.ondeAcho && onde.aberta(chave) && <DicaOndeAcho id={idOnde}>{extra.ondeAcho}</DicaOndeAcho>}
        {extra.dica && <p id={`${chave}_ajuda`} className={s.dica}>{extra.dica}</p>}
      </div>
    );
  };

  /* ---------- antes de começar (só no guia) ---------- */
  if (passo === "antes") {
    return (
      <div className={s.raiz} data-testid="meta-antes">
        {barra}
        <FalaDaAssistente>Antes, confira se você tem estas três coisas. Sem elas, a Meta não libera o número.</FalaDaAssistente>
        <AntesDeComecar
          itens={[
            { titulo: "Conta Business verificada na Meta", texto: "No Gerenciador de Negócios da sua empresa." },
            { titulo: "Um app no painel da Meta com o WhatsApp", texto: "Em developers.facebook.com, do tipo Empresa." },
            { titulo: "Um número só para a API", texto: "Ele não pode estar em uso no aplicativo do WhatsApp do celular." },
          ]}
        >
          <b>Ainda não tem a conta verificada?</b> A Meta pode levar dias para liberar. A Zernio liga o WhatsApp em
          minutos, também pela conexão oficial.{" "}
          {onTrocarParaZernio && (
            <Botao variante="discreto" tamanho="compacto" onClick={onTrocarParaZernio} data-testid="meta-usar-zernio">
              Usar a Zernio
            </Botao>
          )}
        </AntesDeComecar>
        <div className={s.acoes} data-so-acao={onBack ? undefined : ""}>
          {onBack && (
            <Botao variante="contorno" onClick={onBack}>
              Voltar
            </Botao>
          )}
          <Botao iconeDepois={<ArrowRight size={18} strokeWidth={2} />} onClick={() => setPasso("dados")} data-testid="meta-tenho-tudo">
            Tenho tudo, continuar
          </Botao>
        </div>
      </div>
    );
  }

  /* ---------- dados da conta ---------- */
  if (passo === "dados") {
    return (
      <div className={s.raiz}>
        {barra}
        {guiado && <FalaDaAssistente>Agora, os dados do seu app na Meta. Se não souber onde achar um deles, clique em "Onde acho?".</FalaDaAssistente>}
        <ApiKeyTutorialDialog service="meta_whatsapp" />
        <div className={s.grade} data-colunas="2">
          {campo("phone_number_id", "Phone Number ID", {
            ondeAcho: "No painel da Meta, abra o seu app › WhatsApp › Configuração da API. O Phone Number ID e o Business Account ID ficam logo abaixo do número de telefone.",
          })}
          {campo("business_account_id", "Business Account ID", {
            ondeAcho: "No mesmo lugar do Phone Number ID: o seu app › WhatsApp › Configuração da API, logo abaixo do número.",
          })}
          {campo("access_token", "Access Token", {
            inteiro: true,
            senha: true,
            testid: "meta-access-token",
            ondeAcho: "Use um token permanente: Gerenciador de Negócios › Usuários do sistema › Gerar token, com as permissões whatsapp_business_messaging e whatsapp_business_management. O token temporário da Configuração da API vence em 24 horas.",
          })}
          {campo("app_secret", "App Secret", {
            inteiro: true,
            senha: true,
            testid: "meta-app-secret",
            dica: "Em developers.facebook.com › seu app › Configurações do app › Básico. É com ele que o CRM confere que cada mensagem veio mesmo da Meta.",
          })}
          {campo("display_name", "Nome de exibição (opcional)", { inteiro: true, placeholder: "Atendimento Viver de IA" })}
        </div>

        {erro && (
          <div data-testid="meta-erro">
            <Aviso tom="erro" titulo="Não foi possível verificar a conta">
              {erro}
            </Aviso>
          </div>
        )}

        <div className={s.acoes} data-so-acao={onBack || guiado ? undefined : ""}>
          {guiado ? (
            <Botao variante="contorno" onClick={() => setPasso("antes")} disabled={verify.isPending}>
              Voltar
            </Botao>
          ) : (
            onBack && (
              <Botao variante="contorno" onClick={onBack} disabled={verify.isPending}>
                Voltar
              </Botao>
            )
          )}
          <Botao onClick={handleVerify} carregando={verify.isPending} data-testid="meta-verify">
            {verify.isPending ? "Verificando…" : "Verificar conta"}
          </Botao>
        </div>
      </div>
    );
  }

  /* ---------- webhook na Meta: o passo que ficava para trás ---------- */
  if (passo === "webhook" && conta) {
    return (
      <div className={s.raiz} data-testid="meta-webhook">
        {barra}
        {guiado ? (
          <FalaDaAssistente>
            Agora é no site da Meta. Copie estes dois dados e cole lá. Eu fico de olho: quando a Meta confirmar, esta tela
            muda sozinha.
          </FalaDaAssistente>
        ) : null}
        <div data-testid="meta-verificada">
          <Estado tom="sucesso" rotulo={conta.phone_number ? `Conta verificada · ${conta.phone_number}` : "Conta verificada"} />
        </div>

        <section className={s.bloco} aria-labelledby="meta-webhook-titulo">
          <h3 id="meta-webhook-titulo" className={s.secaoTitulo}>Dados do webhook</h3>
          <p className={s.dica}>URL do webhook</p>
          <div className={s.copiar}>
            <code>{webhookUrl()}</code>
            <BotaoIcone
              rotulo="Copiar URL do webhook"
              icone={<Copy size={18} strokeWidth={1.75} />}
              onClick={() => copiar(webhookUrl(), "URL do webhook copiada.")}
            />
          </div>
          <p className={s.dica}>Token de verificação</p>
          <div className={s.copiar}>
            <code data-testid="meta-verify-token">{conta.verify_token}</code>
            <BotaoIcone
              rotulo="Copiar token de verificação"
              icone={<Copy size={18} strokeWidth={1.75} />}
              onClick={() => copiar(conta.verify_token, "Token de verificação copiado.")}
            />
          </div>
        </section>

        <section className={s.bloco} aria-labelledby="meta-painel-titulo">
          <h3 id="meta-painel-titulo" className={s.secaoTitulo}>No painel da Meta</h3>
          <ol className={m.naMeta}>
            <li>
              Abra o seu app no painel da Meta.
              <span className={m.sub}>É o mesmo app de onde vieram os dados do passo anterior.</span>
              <span className={`${m.sub} ${m.abrir}`}>
                <AncoraBotao
                  href={PAINEL_DA_META}
                  externo
                  variante="contorno"
                  tamanho="compacto"
                  iconeDepois={<ExternalLink size={16} strokeWidth={1.75} />}
                  data-testid="meta-abrir-painel"
                >
                  Abrir o painel da Meta
                </AncoraBotao>
              </span>
            </li>
            <li>
              Vá em <span className={m.termo}>Casos de uso</span> › <span className={m.termo}>Personalizar</span> ›{" "}
              <span className={m.termo}>Configuração</span>.
              <span className={m.sub}>Em apps antigos: WhatsApp › Configuração, no menu da esquerda.</span>
            </li>
            <li>
              Em <b>Webhook</b>, cole a URL em <span className={m.termo}>URL de callback</span> e o token em{" "}
              <span className={m.termo}>Verificar token</span>. Clique em <span className={m.termo}>Verificar e salvar</span>.
            </li>
            <li>
              Em <span className={m.termo}>Campos do webhook</span>, ative <b>messages</b>.
              <span className={m.sub}>Sem isso, a Meta confirma o webhook mas não manda as mensagens. Deixe o app no modo Ao vivo.</span>
            </li>
          </ol>
        </section>

        <EsperaAoVivo titulo={demorouWebhook ? "Ainda esperando a Meta" : "Esperando a Meta confirmar…"} testId="meta-espera-webhook">
          {demorouWebhook
            ? 'Já clicou em "Verificar e salvar" lá? Se a Meta mostrou erro, veja abaixo o que fazer.'
            : 'Quando você clicar em "Verificar e salvar" lá, esta tela muda sozinha. Pode deixar esta aba aberta.'}
        </EsperaAoVivo>

        <Recolhivel id={ID_AJUDA_WEBHOOK} titulo="A Meta mostrou erro?" superficie="nenhuma" data-testid="meta-ajuda-webhook">
          <div className={m.ajuda}>
            <p className={m.erroItem}>
              <b>"O token de verificação não confere"</b>
              Copie o token de novo por aqui e cole sem espaço no começo ou no fim.
            </p>
            <p className={m.erroItem}>
              <b>"Não foi possível validar a URL de callback"</b>
              Copie a URL inteira, começando em https://. Ela termina em /meta-webhook.
            </p>
            <p className={m.erroItem}>
              <b>Não acho "Configuração"</b>
              No app antigo ela fica em WhatsApp › Configuração. Se o app não tem o WhatsApp, adicione o produto WhatsApp primeiro.
            </p>
          </div>
        </Recolhivel>

        <div className={s.acoes}>
          <Botao variante="contorno" onClick={() => setPasso("dados")}>
            Voltar
          </Botao>
          {onLater && (
            <Botao variante="discreto" onClick={onLater} data-testid="meta-terminar-depois">
              {rotuloDepois}
            </Botao>
          )}
        </div>
      </div>
    );
  }

  /* ---------- a Meta confirmou (só no guia) ---------- */
  if (passo === "confirmado") {
    return (
      <div className={s.raiz} data-testid="meta-confirmado">
        {barra}
        <div className={m.conclusao}>
          <Simbolo estado="check" tamanho={72} rotulo="Webhook confirmado" />
          <div className={m.conclusaoTextos}>
            <Estado tom="sucesso" rotulo="Webhook confirmado" />
            <p className={m.conclusaoTitulo}>A Meta confirmou o webhook.</p>
            <p className={m.conclusaoTexto}>Agora, um teste rápido: ver a primeira mensagem chegar.</p>
            <div className={m.botoes}>
              <Botao iconeDepois={<ArrowRight size={18} strokeWidth={2} />} onClick={fazerTeste} data-testid="meta-fazer-teste">
                Fazer o teste
              </Botao>
              <Botao variante="discreto" onClick={() => onConnected()} data-testid="meta-pular-teste">
                Pular o teste
              </Botao>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- o teste da primeira mensagem (só no guia) ---------- */
  if (passo === "teste" && conta) {
    return (
      <div className={s.raiz} data-testid="meta-teste">
        {barra}
        <FalaDaAssistente>Pegue outro celular e mande um "oi" para o seu número pelo WhatsApp. Quando chegar aqui, eu te mostro.</FalaDaAssistente>
        {conta.phone_number && (
          <div className={m.numero}>
            <div>
              <p className={s.dica}>O seu número no Flow CRM</p>
              <p className={m.numeroValor}>{conta.phone_number}</p>
            </div>
            <BotaoIcone
              rotulo="Copiar o número"
              icone={<Copy size={18} strokeWidth={1.75} />}
              onClick={() => copiar(conta.phone_number ?? "", "Número copiado.")}
            />
          </div>
        )}
        <EsperaAoVivo titulo="Esperando a primeira mensagem…" testId="meta-espera-mensagem">
          {demorouTeste
            ? "Não chegou em 1 minuto? No painel da Meta, confira se messages está ativo em Campos do webhook e se o app está no modo Ao vivo (no alto da página)."
            : "Assim que ela chegar, aparece aqui."}
        </EsperaAoVivo>
        <div className={s.acoes}>
          <Botao variante="contorno" onClick={() => setPasso("confirmado")}>
            Voltar
          </Botao>
          <Botao variante="discreto" onClick={() => onConnected()} data-testid="meta-pular-teste">
            Pular o teste
          </Botao>
        </div>
      </div>
    );
  }

  return null;
}
