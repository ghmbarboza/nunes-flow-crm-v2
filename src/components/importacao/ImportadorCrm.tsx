import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert, ExternalLink, Plug, RefreshCw, Unplug } from "lucide-react";
import { Botao, BotaoLink, Campo, CampoDeEscolha, CampoSenha, Cartao, CartaoTopo, Esqueleto } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GuiaEmVideo } from "@/components/guia/GuiaEmVideo";
import { Confirmar } from "@/components/settings/Confirmar";
import { s } from "@/components/importacao/estilos";
import { AvisoDemo, ErroAoCarregar, ErroAoComecar, EsperaDoMotor, PreviaDoFunil } from "@/components/importacao/pecas";
import {
  TEXTO_CRM_VAZIO, TEXTO_OUTROS, TEXTO_OUTROS_FUNIS, TEXTO_SALESFORCE_DEPOIS, TEXTO_VAMOS_TRAZER_TUDO, TITULO_OUTROS, chaveDaOrigem, plural,
  textoDoDeParaDoCrm, textoDoErroAoComecar, textoDoLinkDaChave,
} from "@/components/importacao/textos";
import { usePlanoNoMotor } from "@/components/importacao/usePlanoNoMotor";
import { formatDateTime } from "@/lib/format";
import { IMPORT_KIND_LABELS, sugerirEtapa } from "@/lib/importacao";
import { funilDoCrm } from "@/lib/importacaoFunil";
import { guiaDoCrm } from "@/lib/guias";
import { linkDaConexao, useSistemasDaEmpresa } from "@/lib/ferramentaExterna";
import { abrirConexaoPelosPrimeirosPassos, esquecerPrimeirosPassos } from "@/lib/voltaDaConexao";
import { contagemEmTexto, textoDaBarra } from "@/lib/importacaoResumo";
import type { EstadoDaImportacao, PlanoDoCrm } from "@/lib/importacaoTipos";
import { useStages } from "@/hooks/useDeals";
import { useOrgApiKey } from "@/hooks/useOrgApiKey";
import { useOrgId } from "@/hooks/useOrgId";
import {
  CRM_ENTITY_LABEL, CRM_PROVIDERS, CRM_SYNC_ORDER, useConnectCrm, useCrmConnections, useDisconnectCrm, useRefreshCrmStructure, useStartCrmOAuth,
  type CrmConnection, type CrmEntity, type CrmProviderInfo, type CrmStructure,
} from "@/hooks/useCrmConnections";

const PRIMEIRA_ETAPA = "__first__";
const TITULO_ERRO_DAS_CONEXOES = "Não foi possível carregar as conexões";

/**
 * Conectar outro CRM e trazer empresas, contatos e negócios: o mesmo em
 * Configurações › Importação › Outro CRM e nos Primeiros passos.
 *
 * Cada CRM é um cartão do kit. Nas Configurações, cartões da página; nos
 * Primeiros passos, blocos dentro do cartão da tela (tom canvas, sem cartão
 * dentro de cartão).
 *
 * Configurações: o cartão de hoje (estrutura, de/para, "Sincronizar tudo",
 * "Só …", reler, desconectar), rodando pelo motor.
 * Onboarding: conecta por token (o Salesforce fica para Configurações, porque
 * o login dele sai da página), mostra o que vem ("Vamos trazer …") e, com
 * `funilLivre`, a prévia do funil do primeiro funil do CRM; o botão
 * "Importar e seguir" entrega o plano com os três tipos.
 *
 * Nos dois, o primeiro cartão é "Outros": o CRM que não está na lista vai
 * para a conversa "Conectar meu sistema" (manual + chave), que traz clientes e
 * produtos. Vindo dos Primeiros passos, a conversa volta para /setup.
 */
export interface PropsImportadorCrm {
  modo: "configuracoes" | "onboarding";
  funilLivre?: boolean;
  avisoDemo?: boolean;
  onConfirmar: (plano: PlanoDoCrm) => Promise<void> | void;
  estado?: EstadoDaImportacao;
  /** Onboarding: "Voltar" para a escolha. */
  onVoltar?: () => void;
}

export function ImportadorCrm(props: PropsImportadorCrm): JSX.Element | null {
  return props.modo === "onboarding" ? <CrmNoOnboarding {...props} /> : <CrmNasConfiguracoes {...props} />;
}

const ESTRUTURA_VAZIA: CrmStructure = { pipelines: [], fields: {}, counts: {}, users: [] };

function estruturaDe(conexao: Pick<CrmConnection, "structure">): CrmStructure {
  return (conexao.structure ?? ESTRUTURA_VAZIA) as unknown as CrmStructure;
}

/**
 * Soma das contagens dos tipos pedidos. Só quando o CRM informou todas: com
 * uma faltando, a conta ficaria menor que o que chega ("340 de 200").
 */
function totalEsperadoDe(estrutura: CrmStructure, kinds: CrmEntity[]): number | null {
  let soma = 0;
  for (const k of kinds) {
    const n = estrutura.counts?.[k];
    if (typeof n !== "number") return null;
    soma += n;
  }
  return soma;
}

/** O de/para salvo na conexão, completado com a etapa sugerida para cada etapa da origem. */
function deParaSugerido(salvo: Record<string, string>, estrutura: CrmStructure, stages: { id: string; name: string }[] | undefined): Record<string, string> {
  const mapa = { ...salvo };
  if (!stages?.length) return mapa;
  for (const p of estrutura.pipelines) {
    for (const e of p.stages) if (!mapa[e.name]) { const s = sugerirEtapa(e.name, stages); if (s) mapa[e.name] = s; }
  }
  return mapa;
}

/**
 * O que vem do CRM. A contagem só quando o CRM informou os três tipos: com um
 * faltando, a frase daria a entender que ele não vem.
 */
function textoDoQueVem(estrutura: CrmStructure): string {
  const c = estrutura.counts ?? {};
  const { contacts, companies, deals } = c;
  if (typeof contacts !== "number" || typeof companies !== "number" || typeof deals !== "number") return TEXTO_VAMOS_TRAZER_TUDO;
  if (contacts + companies + deals === 0) return TEXTO_CRM_VAZIO;
  return `Vamos trazer ${contagemEmTexto({ contatos: contacts, empresas: companies, negocios: deals, atividades: 0 })}.`;
}

type Modo = PropsImportadorCrm["modo"];

/** Nas Configurações o cartão é da página; nos Primeiros passos, um bloco dentro do cartão da tela. */
const tomDo = (modo: Modo) => (modo === "onboarding" ? "canvas" : "branco");
/** Nos Primeiros passos o nome do CRM fica sob o h1 da tela e o h2 dela. */
const nivelDo = (modo: Modo) => (modo === "onboarding" ? 3 : 2);

/** "1 campo personalizado", "3 campos personalizados". */
function camposPersonalizados(n: number): string {
  return `${n} ${n === 1 ? "campo personalizado" : "campos personalizados"}`;
}

/** O nome do funil de lá, sob a etapa, quando o CRM tem mais de um. */
function nomeDoFunil(estrutura: CrmStructure, pipelineId: string): string {
  const nome = estrutura.pipelines.find((p) => p.id === pipelineId)?.name;
  return nome ? `Funil ${nome}` : "";
}

function nomeDoTipo(kind: string): string {
  return CRM_ENTITY_LABEL[kind as CrmEntity] ?? IMPORT_KIND_LABELS[kind as keyof typeof IMPORT_KIND_LABELS] ?? kind;
}

/* ───────────────────────── Outros ───────────────────────── */

/**
 * "Outros": o CRM que não está na lista. Abre a conversa "Conectar meu
 * sistema". No onboarding, marca a ida (a conversa volta para os Primeiros
 * passos); em Configurações, apaga uma ida antiga, que não vale para quem
 * abriu por aqui. Sem a tabela dos sistemas (a migration não chegou), some.
 */
function CartaoOutros({ modo }: { modo: Modo }) {
  const navigate = useNavigate();
  const orgId = useOrgId();
  const { semTabela } = useSistemasDaEmpresa();
  if (semTabela) return null;

  const abrir = () => {
    if (modo === "onboarding") abrirConexaoPelosPrimeirosPassos(orgId);
    else esquecerPrimeirosPassos();
    navigate(linkDaConexao());
  };

  return (
    <Cartao tom={tomDo(modo)} data-testid="crm-provider-outros">
      <CartaoTopo
        nivel={nivelDo(modo)}
        titulo={TITULO_OUTROS}
        apoio={TEXTO_OUTROS}
        acao={
          <Botao variante="contorno" tamanho="compacto" icone={<Plug size={18} strokeWidth={1.5} />} onClick={abrir} data-testid="crm-open-outros">
            Conectar
          </Botao>
        }
      />
    </Cartao>
  );
}

/* ───────────────────────── Configurações ───────────────────────── */

function CrmNasConfiguracoes({ avisoDemo = false, onConfirmar, estado }: PropsImportadorCrm) {
  const { data: conexoes, isLoading, error, refetch } = useCrmConnections();
  const [params, setParams] = useSearchParams();
  // Um cartão aberto por vez: um formulário e um guia em vídeo na tela.
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    const conectado = params.get("crm_connected");
    const erro = params.get("crm_error");
    if (!conectado && !erro) return;
    if (conectado) toast.success("Conta autorizada. A estrutura do CRM foi lida.");
    if (erro) toast.error(`Não foi possível conectar: ${erro}`);
    const proximos = new URLSearchParams(params);
    proximos.delete("crm_connected");
    proximos.delete("crm_error");
    setParams(proximos, { replace: true });
  }, [params, setParams]);

  // Só a lista que não veio é erro: com ela na tela, uma releitura que falha não a tira.
  if (error && !conexoes) return <ErroAoCarregar titulo={TITULO_ERRO_DAS_CONEXOES} erro={error} aoTentar={() => void refetch()} />;
  if (isLoading) return <Esqueleto forma="bloco" altura={160} rotulo="Carregando as conexões" />;

  return (
    <div className={s.pilha} data-testid="crm-connect">
      <p className={s.nota}>
        Conecte a conta do CRM que você usa hoje. O FlowCRM lê os funis, as etapas, os campos e os responsáveis, e você confere em
        qual etapa daqui entra cada etapa de lá. A sincronização traz empresas, contatos e negócios sem duplicar: o que já tem o
        mesmo código de origem, e-mail ou telefone é atualizado.
      </p>
      <CartaoOutros modo="configuracoes" />
      {CRM_PROVIDERS.map((p) => {
        const conexao = (conexoes ?? []).find((c) => c.provider === p.id);
        return conexao
          ? <ConexaoCard key={p.id} info={p} conexao={conexao} avisoDemo={avisoDemo} onConfirmar={onConfirmar} estado={estado} />
          : <ConectarCard key={p.id} modo="configuracoes" info={p} aberto={aberto === p.id} aoAbrir={(v) => setAberto(v ? p.id : null)} />;
      })}
    </div>
  );
}

/**
 * O formulário de conectar por token (ou o OAuth do Salesforce). Com
 * `onConectado` (onboarding), quem usa recebe a conexão nova e segue sem toast.
 */
function ConectarCard({ modo, info, onConectado, aberto, aoAbrir: setAberto }: {
  modo: Modo; info: CrmProviderInfo; onConectado?: (c: CrmConnection) => void; aberto: boolean; aoAbrir: (aberto: boolean) => void;
}) {
  const conectar = useConnectCrm();
  const [token, setToken] = useState("");
  const [domain, setDomain] = useState("");

  const enviar = async () => {
    try {
      const r = await conectar.mutateAsync({ provider: info.id, token, domain: domain || undefined });
      setToken("");
      setDomain("");
      setAberto(false);
      // Sem aviso de sucesso: o cartão vira o da conexão, com a estrutura e o sincronizar.
      onConectado?.(r.connection);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível conectar.");
    }
  };

  // O guia em vídeo abre sozinho com o "Conectar" e some com "Cancelar" ou quando a conexão entra (o cartão sai da tela).
  const guia = aberto && info.auth === "token" ? guiaDoCrm(info.id, onConectado ? "primeiros-passos" : "configuracoes") : null;

  return (
    <Cartao tom={tomDo(modo)} data-testid={`crm-provider-${info.id}`}>
      <div className={s.pilha}>
        <GuiaEmVideo guia={guia} />
        <CartaoTopo
          nivel={nivelDo(modo)}
          titulo={info.label}
          // O link de onde pegar a chave fica com o texto de apoio: no celular a ação desce
          // para baixo do topo, e o link vinha depois do "Conectar".
          apoio={
            <>
              {info.help}
              <LinkDaChave info={info} />
            </>
          }
          acao={
            aberto ? null : (
              <Botao variante="contorno" tamanho="compacto" icone={<Plug size={18} strokeWidth={1.5} />} onClick={() => setAberto(true)} data-testid={`crm-open-${info.id}`}>
                Conectar
              </Botao>
            )
          }
        />
        {aberto && info.auth === "oauth" && <SalesforceOAuth />}
        {aberto && info.auth === "token" && (
          <div className={s.campos}>
            {info.domain && (
              <Campo
                id={`crm-domain-${info.id}`}
                rotulo={info.domain.label}
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="minhaempresa"
                sufixo={<span className={s.sufixo}>{info.domain.suffix}</span>}
                data-testid={`crm-domain-${info.id}`}
              />
            )}
            <CampoSenha
              id={`crm-token-${info.id}`}
              rotulo={info.tokenLabel}
              autoComplete="off"
              rotuloMostrar="Mostrar chave"
              rotuloOcultar="Ocultar chave"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              data-testid={`crm-token-${info.id}`}
            />
            <div className={s.botoes}>
              <Botao tamanho="compacto" onClick={enviar} disabled={conectar.isPending || !token.trim()} data-testid={`crm-connect-${info.id}`}>
                {conectar.isPending ? "Lendo a estrutura…" : "Conectar e ler a estrutura"}
              </Botao>
              <Botao variante="discreto" tamanho="compacto" onClick={() => setAberto(false)}>Cancelar</Botao>
            </div>
          </div>
        )}
      </div>
    </Cartao>
  );
}

/**
 * Onde a pessoa pega a chave do sistema, em outra aba: a tela da chave ou a ajuda oficial.
 * Vai dentro do apoio do topo (um <p>): numa linha própria, logo abaixo do texto.
 */
function LinkDaChave({ info }: { info: CrmProviderInfo }) {
  if (!info.chave) return null;
  const { texto, rotulo } = textoDoLinkDaChave(info.label, info.chave);
  return (
    <span className={s.linhaDoLink}>
      <a
        href={info.chave.url}
        target="_blank"
        rel="noopener noreferrer"
        hrefLang={info.chave.ingles ? "en" : undefined}
        aria-label={rotulo}
        className={s.link}
        data-testid={`crm-chave-${info.id}`}
      >
        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
        {texto}
      </a>
    </span>
  );
}

function SalesforceOAuth() {
  const { data: temKey } = useOrgApiKey("salesforce_client_id");
  const { data: temSecret } = useOrgApiKey("salesforce_client_secret");
  const iniciar = useStartCrmOAuth();
  const pronto = !!temKey && !!temSecret;

  const autorizar = async () => {
    try {
      const url = await iniciar.mutateAsync("salesforce");
      window.location.assign(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível iniciar a autorização.");
    }
  };

  return (
    <div className={s.pilha}>
      <p className={s.nota}>
        {/* Consumer Key e Consumer Secret: os nomes que a pessoa acha na tela do Salesforce. */}
        {pronto
          ? "As credenciais do aplicativo do Salesforce já estão em Integrações. Autorize a conta para ler a estrutura."
          : "Cadastre o Consumer Key e o Consumer Secret do aplicativo do Salesforce em Configurações › Integrações."}
      </p>
      <div className={s.botoes}>
        <BotaoLink variante="contorno" tamanho="compacto" to="/settings/integrations?integration=salesforce" data-testid="crm-sf-integracoes">
          {pronto ? "Gerenciar em Integrações" : "Cadastrar em Integrações"}
        </BotaoLink>
        <Botao tamanho="compacto" onClick={autorizar} disabled={!pronto} carregando={iniciar.isPending} data-testid="crm-sf-authorize">Autorizar no Salesforce</Botao>
      </div>
    </div>
  );
}

/** O cabeçalho da conexão: provedor, conta e a última sincronização. O ícone reforça; o texto informa. */
function CabecalhoDaConexao({ modo, info, conexao, acao }: { modo: Modo; info: CrmProviderInfo; conexao: CrmConnection; acao?: ReactNode }) {
  const comErro = conexao.status === "error";
  return (
    <CartaoTopo
      nivel={nivelDo(modo)}
      titulo={
        <span className={s.conectado}>
          {comErro
            ? <CircleAlert size={18} strokeWidth={1.75} aria-hidden="true" style={{ color: "var(--via-erro)" }} />
            : <CheckCircle2 size={18} strokeWidth={1.75} aria-hidden="true" style={{ color: "var(--via-sucesso)" }} />}
          {info.label} conectado{conexao.account_domain ? ` · ${conexao.account_domain}` : ""}
        </span>
      }
      apoio={
        <>
          {conexao.last_sync_at ? `Última sincronização ${formatDateTime(conexao.last_sync_at)}` : "Ainda não sincronizado"}
          {conexao.last_error ? ` · ${conexao.last_error}` : ""}
        </>
      }
      acao={acao}
    />
  );
}

function ConexaoCard({ info, conexao, avisoDemo, onConfirmar, estado }: {
  info: CrmProviderInfo; conexao: CrmConnection; avisoDemo: boolean;
  onConfirmar: (plano: PlanoDoCrm) => Promise<void> | void; estado?: EstadoDaImportacao;
}) {
  const estrutura = useMemo(() => estruturaDe(conexao), [conexao]);
  const { data: stages } = useStages();
  const reler = useRefreshCrmStructure();
  const desconectar = useDisconnectCrm();
  const etapasOrigem = useMemo(() => estrutura.pipelines.flatMap((p) => p.stages), [estrutura]);
  const [mapa, setMapa] = useState<Record<string, string>>(() => ({ ...((conexao.stage_map ?? {}) as Record<string, string>) }));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<{ texto: string; kinds: CrmEntity[] } | null>(null);
  // O plano deste cartão no motor. Uma conexão por provedor: o provedor é a chave,
  // e o cartão volta a acompanhar se a sub-aba for trocada no meio.
  const chave = chaveDaOrigem({ tipo: "crm", provedor: info.id, nome: info.label });
  const plano = usePlanoNoMotor(estado, chave);

  useEffect(() => {
    if (!stages?.length) return;
    // Sem sugestão nova, o mesmo objeto: evita renderizar de novo à toa.
    setMapa((atual) => {
      const proximo = deParaSugerido(atual, estrutura, stages);
      return Object.keys(proximo).length === Object.keys(atual).length ? atual : proximo;
    });
  }, [stages, estrutura]);

  const [desconectando, setDesconectando] = useState(false);
  const fim = plano.fim;
  const ocupado = enviando || plano.esperando || estado?.fase === "rodando";
  // Outro plano (outro cartão ou a planilha) no motor: só explica o botão desligado.
  const esperaOutro = estado?.fase === "rodando" && !enviando && !plano.esperando ? estado : null;

  const rodar = async (kinds: CrmEntity[]) => {
    setErro(null);
    setEnviando(true);
    const noInicio = estado;
    try {
      await onConfirmar({
        tipo: "crm", connectionId: conexao.id, provedor: info.id, nome: info.label, kinds, stageMap: mapa,
        funil: null, totalEsperado: totalEsperadoDe(estrutura, kinds),
      });
      plano.acompanhar(chave, noInicio);
    } catch (e) {
      setErro({ texto: textoDoErroAoComecar(e), kinds });
    } finally {
      setEnviando(false);
    }
  };

  // Fica o aviso: a contagem e o de/para do cartão não mudam na hora.
  const relerEstrutura = async () => {
    try {
      await reler.mutateAsync(conexao.id);
      toast.success("Estrutura atualizada.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
    }
  };

  // Sem aviso de sucesso: o cartão volta a ser o de conectar. Na falha, a pergunta fica aberta.
  const sair = async () => {
    try {
      await desconectar.mutateAsync(conexao.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
      throw e;
    }
  };

  return (
    <Cartao data-testid={`crm-connection-${info.id}`}>
      <div className={s.pilha}>
        <CabecalhoDaConexao
          modo="configuracoes"
          info={info}
          conexao={conexao}
          acao={
            <>
              <Botao variante="discreto" tamanho="compacto" icone={<RefreshCw size={18} strokeWidth={1.5} />} onClick={() => void relerEstrutura()} carregando={reler.isPending}>
                Reler estrutura
              </Botao>
              <Botao variante="discreto" tamanho="compacto" icone={<Unplug size={18} strokeWidth={1.5} />} onClick={() => setDesconectando(true)} disabled={desconectar.isPending} data-testid={`crm-disconnect-${info.id}`}>
                Desconectar
              </Botao>
            </>
          }
        />

        <div className={s.contagens}>
          {CRM_SYNC_ORDER.map((k) => (
            <Cartao key={k} as="div" tom="canvas" recheio="compacto">
              <div className={s.contagem}>
                <strong>{CRM_ENTITY_LABEL[k]}</strong>
                <span>{typeof estrutura.counts?.[k] === "number" ? `${estrutura.counts[k]} no CRM de lá` : "Quantidade não informada"}</span>
                <span>{camposPersonalizados((estrutura.fields?.[k] ?? []).filter((f) => f.custom).length)}</span>
              </div>
            </Cartao>
          ))}
        </div>

        {etapasOrigem.length > 0 && (
          <fieldset className={s.depara}>
            <legend className={s.legenda}>{textoDoDeParaDoCrm(estrutura.pipelines.length)}</legend>
            {etapasOrigem.map((e) => {
              const id = `crm-etapa-${info.id}-${e.pipeline}-${e.id}`;
              // Com mais de um funil lá, o nome do funil fica sob a etapa e descreve a escolha.
              const dica = estrutura.pipelines.length > 1 ? nomeDoFunil(estrutura, e.pipeline) : "";
              return (
                <CampoDeEscolha key={`${e.pipeline}-${e.id}`} id={id} rotulo={e.name} dica={dica || undefined}>
                  <Select value={mapa[e.name] || PRIMEIRA_ETAPA} onValueChange={(v) => setMapa({ ...mapa, [e.name]: v === PRIMEIRA_ETAPA ? "" : v })}>
                    <SelectTrigger
                      id={id}
                      className={classesCampo.gatilho}
                      aria-describedby={dica ? `${id}-dica` : undefined}
                      data-testid={`crm-stage-${e.id}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={PRIMEIRA_ETAPA}>Primeira etapa do funil</SelectItem>
                      {(stages ?? []).map((st) => <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </CampoDeEscolha>
              );
            })}
          </fieldset>
        )}

        {avisoDemo && <AvisoDemo />}
        {erro && <ErroAoComecar texto={erro.texto} onTentar={() => rodar(erro.kinds)} ocupado={ocupado} />}

        <div className={s.botoes}>
          <Botao tamanho="compacto" onClick={() => rodar(CRM_SYNC_ORDER)} disabled={ocupado} data-testid={`crm-sync-all-${info.id}`}>Sincronizar tudo</Botao>
          {CRM_SYNC_ORDER.map((k) => (
            <Botao key={k} variante="contorno" tamanho="compacto" onClick={() => rodar([k])} disabled={ocupado} data-testid={`crm-sync-${k}-${info.id}`}>Só {CRM_ENTITY_LABEL[k].toLowerCase()}</Botao>
          ))}
          {/* O motor conta o andamento do plano inteiro, não de cada tipo: o texto é o da barra. */}
          {plano.rodandoEste && estado?.fase === "rodando" && (
            <span className={s.meta} data-testid="crm-sync-progress">{textoDaBarra(estado)}</span>
          )}
          {esperaOutro && <EsperaDoMotor estado={esperaOutro} />}
        </div>

        {fim && fim.resumo.porTipo.length > 0 && (
          <ul className={`${s.lista} ${s.texto}`} data-testid="crm-sync-result">
            {fim.resumo.porTipo.map((r) => (
              <li key={r.importId || r.kind}>
                {nomeDoTipo(r.kind)}: {r.parou ? "parou no meio. " : ""}{plural(r.criados, "criado")}, {plural(r.atualizados, "atualizado")}, {r.erros} com erro.
              </li>
            ))}
            {/* Com falha, o tipo que parou não tem desfazer: a frase enganaria. */}
            {fim.fase !== "falhou" && (
              <li className={s.meta}>O detalhe e o desfazer ficam em Histórico.</li>
            )}
          </ul>
        )}
      </div>
      <Confirmar
        aberto={desconectando}
        titulo={`Desconectar o ${info.label}?`}
        descricao="A chave de acesso sai daqui e a sincronização para. O que já entrou no CRM fica. Para trazer mais, conecte de novo."
        acao="Desconectar"
        carregando={desconectar.isPending}
        aoConfirmar={sair}
        aoFechar={() => setDesconectando(false)}
        testId={`crm-disconnect-${info.id}-confirmar`}
      />
    </Cartao>
  );
}

/* ───────────────────────── Onboarding ───────────────────────── */

function CrmNoOnboarding({ funilLivre = false, avisoDemo = false, onConfirmar, estado, onVoltar }: PropsImportadorCrm) {
  const { data: conexoes, isLoading, error, refetch } = useCrmConnections();
  // A conexão feita agora. A lista do banco chega logo depois (a mutação invalida).
  const [nova, setNova] = useState<CrmConnection | null>(null);
  // Um cartão aberto por vez: um formulário e um guia em vídeo na tela.
  const [aberto, setAberto] = useState<string | null>(null);

  if (error && !conexoes) return <ErroAoCarregar titulo={TITULO_ERRO_DAS_CONEXOES} erro={error} aoTentar={() => void refetch()} />;
  if (isLoading) return <Esqueleto forma="bloco" altura={160} rotulo="Carregando as conexões" />;

  const lista = conexoes ?? [];
  // Uma conexão por vez: a feita agora; senão a mais recente que já existia.
  const ativa = (nova && (lista.find((c) => c.id === nova.id) ?? nova)) ?? lista[lista.length - 1] ?? null;
  const info = ativa ? CRM_PROVIDERS.find((p) => p.id === ativa.provider) : undefined;

  if (ativa && info) {
    return (
      <PainelDoOnboarding
        key={ativa.id} info={info} conexao={ativa} funilLivre={funilLivre} avisoDemo={avisoDemo}
        onConfirmar={onConfirmar} estado={estado} onVoltar={onVoltar} onDesconectado={() => setNova(null)}
      />
    );
  }

  return (
    <div className={s.pilha} data-testid="crm-connect">
      <CartaoOutros modo="onboarding" />
      {CRM_PROVIDERS.map((p) =>
        p.auth === "token" ? (
          <ConectarCard key={p.id} modo="onboarding" info={p} onConectado={setNova} aberto={aberto === p.id} aoAbrir={(v) => setAberto(v ? p.id : null)} />
        ) : (
          // O login do Salesforce sai da página: fica para Configurações.
          <Cartao key={p.id} tom="canvas" data-testid={`crm-provider-${p.id}`}>
            <CartaoTopo nivel={3} titulo={p.label} apoio={TEXTO_SALESFORCE_DEPOIS} />
          </Cartao>
        ),
      )}
      {onVoltar && (
        <div className="flex">
          <Botao variante="discreto" onClick={onVoltar} data-testid="dados-voltar">Voltar</Botao>
        </div>
      )}
    </div>
  );
}

function PainelDoOnboarding({ info, conexao, funilLivre, avisoDemo, onConfirmar, estado, onVoltar, onDesconectado }: {
  info: CrmProviderInfo; conexao: CrmConnection; funilLivre: boolean; avisoDemo: boolean;
  onConfirmar: (plano: PlanoDoCrm) => Promise<void> | void; estado?: EstadoDaImportacao;
  onVoltar?: () => void; onDesconectado: () => void;
}) {
  const estrutura = useMemo(() => estruturaDe(conexao), [conexao]);
  const { data: stages } = useStages();
  const desconectar = useDisconnectCrm();
  const [enviando, setEnviando] = useState(false);
  const [entregue, setEntregue] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const funil = useMemo(() => (funilLivre ? funilDoCrm(estrutura) : null), [funilLivre, estrutura]);
  const vamosTrazer = textoDoQueVem(estrutura);
  const ocupado = enviando || entregue || estado?.fase === "rodando";
  const esperaOutro = estado?.fase === "rodando" && !enviando && !entregue ? estado : null;

  const confirmar = async () => {
    setErro(null);
    setEnviando(true);
    try {
      await onConfirmar({
        tipo: "crm", connectionId: conexao.id, provedor: info.id, nome: info.label, kinds: CRM_SYNC_ORDER,
        // Com o funil vindo do CRM, as etapas nascem com os mesmos nomes: não há de/para.
        stageMap: funil ? {} : deParaSugerido((conexao.stage_map ?? {}) as Record<string, string>, estrutura, stages),
        funil, totalEsperado: totalEsperadoDe(estrutura, CRM_SYNC_ORDER),
      });
      setEntregue(true);
    } catch (e) {
      setErro(textoDoErroAoComecar(e));
    } finally {
      setEnviando(false);
    }
  };

  const sair = async () => {
    try {
      await desconectar.mutateAsync(conexao.id);
      onDesconectado();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
    }
  };

  return (
    // Nos Primeiros passos a conexão já está dentro do cartão da tela: sem outro cartão.
    <div className={s.pilha} data-testid={`crm-connection-${info.id}`}>
      <CabecalhoDaConexao
        modo="onboarding"
        info={info}
        conexao={conexao}
        acao={
          // Recém-conectado aqui: trocar de CRM é desconectar sem pergunta, como hoje.
          <Botao variante="discreto" tamanho="compacto" icone={<Unplug size={18} strokeWidth={1.5} />} onClick={sair} disabled={desconectar.isPending || ocupado} data-testid={`crm-disconnect-${info.id}`}>
            Desconectar
          </Botao>
        }
      />
      <p className={s.texto}>{vamosTrazer}</p>
      {funil && <PreviaDoFunil etapas={funil} extra={estrutura.pipelines.length > 1 ? TEXTO_OUTROS_FUNIS : null} />}
      {avisoDemo && <AvisoDemo />}
      {erro && <ErroAoComecar texto={erro} onTentar={confirmar} ocupado={ocupado} />}
      <div className={s.acoes}>
        {onVoltar ? <Botao variante="discreto" onClick={onVoltar} disabled={enviando} data-testid="dados-voltar">Voltar</Botao> : <span />}
        <div className={s.fim}>
          {esperaOutro && <EsperaDoMotor estado={esperaOutro} />}
          <Botao onClick={confirmar} disabled={ocupado} data-testid="importar-e-seguir">{enviando ? "Começando…" : "Importar e seguir"}</Botao>
        </div>
      </div>
    </div>
  );
}
