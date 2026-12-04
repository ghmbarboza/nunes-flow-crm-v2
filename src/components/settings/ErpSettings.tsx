import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, RefreshCw, Send, Trash2 } from "lucide-react";
import {
  Botao, BotaoIcone, Campo, CampoDeEscolha, CampoSenha, Cartao, CartaoTopo, Esqueleto, Estado, EstadoVazio, Tabela,
  type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Confirmar } from "@/components/settings/Confirmar";
import { Interruptor } from "@/components/settings/agenda/pecas";
import { ErroDeLeitura } from "@/components/settings/integracoes/ErroDeLeitura";
import { copiar, s } from "@/components/settings/webhooks/pecas";
import { useOrgId } from "@/hooks/useOrgId";
import {
  ERP_CANONICAL_FIELDS, ERP_INBOUND_EVENTS, ERP_OUTBOUND_EVENTS,
  credencialParaSalvar, credencialSalva, urlDeSaidaValida,
  useErpConfig, useErpLogs, useRegenerateErpToken, useSaveErpConfig, useTestErpConnection,
  type ErpLog,
} from "@/hooks/useErpIntegration";
import { quandoComHora } from "@/lib/format";
import {
  AUTH_TYPES, CONFIRMAR_TOKEN, ERRO_SALVAR_SEM_HTTPS, ERRO_TESTAR_SEM_ENDERECO, ERRO_URL_HTTP, PLACEHOLDER_SALVA,
  SUCESSO_SALVAR, SUCESSO_TESTE,
} from "./erp/textos";

type Mappings = Record<string, Record<string, string>>;

const SITUACAO_DO_LOG: Record<string, { rotulo: string; tom: TomEstado }> = {
  success: { rotulo: "Deu certo", tom: "sucesso" },
  pending: { rotulo: "Pendente", tom: "andamento" },
};
const FALHOU = { rotulo: "Falhou", tom: "erro" as TomEstado };

const direcao = (log: ErpLog) => (log.direction === "outbound" ? "Saída" : "Entrada");

/**
 * Configurações › Integrações › ERP (o corpo do cartão; o cartão é da IntegrationsTab).
 *
 * Saída: endereço, autenticação, eventos e o mapeamento de campos por evento. Os
 * gatilhos do banco enfileiram e a erp-outbound entrega a cada minuto. Entrada: o
 * endereço da erp-webhook, o token da empresa e o que o CRM faz com cada evento, com
 * o exemplo do corpo para quem programa o ERP. No fim, as últimas chamadas.
 */
export default function ErpSettings() {
  const orgId = useOrgId();
  const leitura = useErpConfig();
  const { data: config, isLoading } = leitura;
  const registros = useErpLogs();
  const { data: logs, isLoading: carregandoLogs } = registros;
  const salvar = useSaveErpConfig();
  const regenerar = useRegenerateErpToken();
  const testar = useTestErpConnection();

  const [isActive, setIsActive] = useState(false);
  const [url, setUrl] = useState("");
  const [authType, setAuthType] = useState<string>("none");
  const [authConfig, setAuthConfig] = useState<Record<string, string>>({});
  const [events, setEvents] = useState<Set<string>>(new Set());
  const [mappings, setMappings] = useState<Mappings>({});
  const [mappingEvent, setMappingEvent] = useState<string>(ERP_OUTBOUND_EVENTS[0].value);
  const [handlers, setHandlers] = useState<Record<string, boolean>>({});
  const [trocandoToken, setTrocandoToken] = useState(false);

  useEffect(() => {
    if (!config) return;
    setIsActive(config.is_active);
    setUrl(config.outbound_url ?? "");
    setAuthType(config.outbound_auth_type ?? "none");
    // A credencial nunca vem do banco (SEG-5): os campos começam vazios.
    setAuthConfig({});
    setEvents(new Set(config.outbound_events ?? []));
    setMappings((config.outbound_field_mappings as Mappings) ?? {});
    setHandlers((config.inbound_event_handlers as Record<string, boolean>) ?? {});
  }, [config]);

  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/erp-webhook`;

  const salva = credencialSalva(config?.outbound_auth_type, authType);
  const urlSemHttps = /^http:\/\//i.test(url.trim());

  // Um formulário que só salva: o aviso de sucesso fica (nada na tela mostra que gravou).
  const submeter = async () => {
    if (!urlDeSaidaValida(url)) {
      toast.error(ERRO_SALVAR_SEM_HTTPS);
      return;
    }
    // Só vai credencial no salvar quando a pessoa digita uma nova.
    const credencial = credencialParaSalvar(config?.outbound_auth_type, authType, authConfig);
    if (credencial.erro) {
      toast.error(credencial.erro);
      return;
    }
    try {
      await salvar.mutateAsync({
        is_active: isActive,
        outbound_url: url.trim() || null,
        outbound_auth_type: authType,
        ...credencial.patch,
        outbound_events: [...events],
        outbound_field_mappings: mappings,
        inbound_event_handlers: handlers,
      });
      setAuthConfig({});
      toast.success(SUCESSO_SALVAR);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  // O teste não muda nada na tela: o aviso diz o resultado.
  const testarConexao = async () => {
    if (!config?.outbound_url && !url.trim()) {
      toast.error(ERRO_TESTAR_SEM_ENDERECO);
      return;
    }
    try {
      await testar.mutateAsync();
      toast.success(SUCESSO_TESTE);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "O teste falhou.");
    }
  };

  // O token novo aparece no campo na hora: sem aviso de sucesso. Na falha, avisa e
  // relança, para a confirmação ficar aberta.
  const trocarToken = async () => {
    try {
      await regenerar.mutateAsync();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível trocar o token.");
      throw e;
    }
  };

  const linhasDoMapa = Object.entries(mappings[mappingEvent] ?? {});

  const setMapa = (canonical: string, erpField: string) => {
    setMappings((m) => {
      const doEvento = { ...(m[mappingEvent] ?? {}) };
      if (erpField) doEvento[canonical] = erpField;
      else delete doEvento[canonical];
      return { ...m, [mappingEvent]: doEvento };
    });
  };

  const campoDaCredencial = (chave: string, valor: string) => setAuthConfig({ ...authConfig, [chave]: valor });

  const colunasDoLog: ColunaDaTabela<ErpLog>[] = [
    { id: "direcao", titulo: "Direção", celula: direcao },
    { id: "evento", titulo: "Evento", celula: (l) => <code className={s.codigo}>{l.event_type}</code> },
    { id: "situacao", titulo: "Situação", celula: (l) => <SituacaoDoLog log={l} /> },
    {
      id: "erro",
      titulo: "Erro",
      celula: (l) => (l.error_msg ? <span className={s.celulaErro} title={l.error_msg}>{l.error_msg}</span> : null),
    },
    { id: "quando", titulo: "Quando", celula: (l) => <span className={s.meta}>{quandoComHora(l.created_at)}</span> },
  ];

  if (isLoading) return <Esqueleto forma="bloco" altura={256} rotulo="Carregando a integração ERP" />;
  if (!orgId) return null;

  // Sem ler o que está salvo, o formulário viria com o padrão, e "Salvar" desligaria a
  // integração e apagaria o endereço, os eventos e o mapeamento. `null` é "nada salvo
  // ainda" (pode configurar); `undefined` com erro é a leitura que falhou.
  if (leitura.isError && config === undefined) {
    return (
      <ErroDeLeitura
        titulo="Não foi possível carregar a integração ERP"
        tentando={leitura.isFetching}
        aoTentarDeNovo={() => void leitura.refetch()}
      >
        Tente de novo para ver e mudar o que está salvo.
      </ErroDeLeitura>
    );
  }

  return (
    <div className={s.secoes} data-testid="erp-corpo">
      {/* ENVIAR (CRM para o ERP) */}
      <section className={s.secao} aria-labelledby="erp-saida-titulo">
        <CartaoTopo
          id="erp-saida-titulo"
          nivel={3}
          titulo="Enviar ao ERP"
          apoio="O CRM manda os eventos marcados para o endereço do seu ERP."
          acao={
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<Send size={18} strokeWidth={1.5} />}
              onClick={testarConexao}
              carregando={testar.isPending}
              data-testid="erp-testar"
            >
              Testar
            </Botao>
          }
        />
        <Campo
          id="erp-url"
          rotulo="Endereço de destino"
          type="url"
          inputMode="url"
          placeholder="https://seu-erp.com/webhook/flowcrm"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          erro={urlSemHttps ? ERRO_URL_HTTP : undefined}
          data-testid="erp-url"
        />

        <div className={s.grade} data-colunas="2">
          <CampoDeEscolha id="erp-auth" rotulo="Autenticação">
            <Select value={authType} onValueChange={setAuthType}>
              <SelectTrigger id="erp-auth" className={classesCampo.gatilho} data-testid="erp-auth"><SelectValue /></SelectTrigger>
              <SelectContent>
                {AUTH_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
          {authType === "bearer" && (
            <CampoSenha
              id="erp-token-out"
              rotulo="Token"
              rotuloMostrar="Mostrar token"
              rotuloOcultar="Ocultar token"
              autoComplete="off"
              placeholder={salva ? PLACEHOLDER_SALVA : undefined}
              value={authConfig.token ?? ""}
              onChange={(e) => campoDaCredencial("token", e.target.value)}
            />
          )}
          {authType === "basic" && (
            <>
              <Campo
                id="erp-user"
                rotulo="Usuário"
                autoComplete="off"
                placeholder={salva ? PLACEHOLDER_SALVA : undefined}
                value={authConfig.username ?? ""}
                onChange={(e) => campoDaCredencial("username", e.target.value)}
              />
              <CampoSenha
                id="erp-pass"
                rotulo="Senha"
                autoComplete="new-password"
                placeholder={salva ? PLACEHOLDER_SALVA : undefined}
                value={authConfig.password ?? ""}
                onChange={(e) => campoDaCredencial("password", e.target.value)}
              />
            </>
          )}
          {authType === "api_key" && (
            <>
              <Campo
                id="erp-header"
                rotulo="Nome do cabeçalho"
                autoComplete="off"
                placeholder={salva ? PLACEHOLDER_SALVA : "X-Api-Key"}
                value={authConfig.header ?? ""}
                onChange={(e) => campoDaCredencial("header", e.target.value)}
              />
              <CampoSenha
                id="erp-key"
                rotulo="Chave"
                rotuloMostrar="Mostrar chave"
                rotuloOcultar="Ocultar chave"
                autoComplete="off"
                placeholder={salva ? PLACEHOLDER_SALVA : undefined}
                value={authConfig.token ?? ""}
                onChange={(e) => campoDaCredencial("token", e.target.value)}
              />
            </>
          )}
        </div>

        {salva && (
          <p className={s.texto} data-testid="erp-credencial-salva">
            Credencial salva. Ela não aparece aqui; para trocar, digite a nova e salve.
          </p>
        )}

        <fieldset className={s.grupo}>
          <legend className={s.rotulo}>Eventos a enviar</legend>
          <div className={s.opcoes} data-colunas="2">
            {ERP_OUTBOUND_EVENTS.map((ev) => (
              <label key={ev.value} className={s.opcao}>
                <Checkbox
                  checked={events.has(ev.value)}
                  onCheckedChange={(v) => {
                    setEvents((prev) => {
                      const next = new Set(prev);
                      if (v === true) next.add(ev.value);
                      else next.delete(ev.value);
                      return next;
                    });
                  }}
                  data-testid={`erp-event-${ev.value}`}
                />
                {ev.label}
              </label>
            ))}
          </div>
        </fieldset>

        {/* Mapeamento de campos por evento: um bloco dentro do cartão, sem outro cartão. */}
        <Cartao tom="canvas" recheio="compacto" ariaLabel="Mapeamento de campos" data-testid="erp-mapa">
          <div className={s.pilha}>
            <CampoDeEscolha
              id="erp-mapa-evento"
              rotulo="Mapear os campos do evento"
              dica="Sem mapeamento, o evento sai com os campos originais (deal.title, contact.email…). Preencha o nome do campo do ERP para renomear; só os campos mapeados vão."
            >
              <Select value={mappingEvent} onValueChange={setMappingEvent}>
                <SelectTrigger id="erp-mapa-evento" className={classesCampo.gatilho} aria-describedby="erp-mapa-evento-dica">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ERP_OUTBOUND_EVENTS.map((ev) => <SelectItem key={ev.value} value={ev.value}>{ev.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
            <ul className={s.mapa} aria-label="Campos do evento">
              {(ERP_CANONICAL_FIELDS[mappingEvent] ?? []).map((canonical) => (
                <li key={canonical} className={s.mapaLinha}>
                  <code className={s.codigo}>{canonical}</code>
                  <span className={s.seta} aria-hidden="true">→</span>
                  <Campo
                    id={`erp-mapa-${canonical}`}
                    rotulo={`Campo do ERP para ${canonical}`}
                    rotuloOculto
                    placeholder="campo_no_erp"
                    value={mappings[mappingEvent]?.[canonical] ?? ""}
                    onChange={(e) => setMapa(canonical, e.target.value.trim())}
                  />
                </li>
              ))}
            </ul>
            {linhasDoMapa.length > 0 && (
              <div>
                <Botao
                  variante="discreto"
                  tamanho="compacto"
                  icone={<Trash2 size={18} strokeWidth={1.5} />}
                  onClick={() => setMappings((m) => ({ ...m, [mappingEvent]: {} }))}
                >
                  Limpar o mapeamento deste evento
                </Botao>
              </div>
            )}
          </div>
        </Cartao>
      </section>

      {/* RECEBER (ERP para o CRM) */}
      <section className={s.secao} aria-labelledby="erp-entrada-titulo">
        <CartaoTopo
          id="erp-entrada-titulo"
          nivel={3}
          titulo="Receber do ERP"
          apoio="O ERP chama este endereço com o token no cabeçalho x-erp-token."
        />
        <div className={s.campoComBotao}>
          <Campo id="erp-inbound-url" rotulo="Endereço do webhook no CRM" readOnly value={webhookUrl} className={s.mono} />
          <Botao variante="contorno" icone={<Copy size={18} strokeWidth={1.5} />} onClick={() => copiar(webhookUrl, "Endereço copiado.")}>
            Copiar
          </Botao>
        </div>
        <div className={s.pilha}>
          <div className={s.campoComBotao}>
            <Campo
              id="erp-inbound-token"
              rotulo="Token de entrada"
              readOnly
              value={config?.inbound_token ?? ""}
              placeholder="Salve a configuração para gerar"
              className={s.mono}
              data-testid="erp-inbound-token"
            />
            {config?.inbound_token ? (
              <BotaoIcone
                rotulo="Copiar o token"
                icone={<Copy size={20} strokeWidth={1.5} />}
                onClick={() => copiar(config.inbound_token, "Token copiado.")}
              />
            ) : null}
            <Botao
              variante="contorno"
              icone={<RefreshCw size={18} strokeWidth={1.5} />}
              disabled={!config}
              onClick={() => setTrocandoToken(true)}
              data-testid="erp-trocar-token"
            >
              Trocar token
            </Botao>
          </div>
          <p className={s.texto}>Ao trocar o token, coloque o novo no ERP: o anterior para de valer na hora.</p>
        </div>

        <fieldset className={s.grupo}>
          <legend className={s.rotulo}>O que o CRM faz ao receber cada evento</legend>
          <ul className={s.lista}>
            {ERP_INBOUND_EVENTS.map((ev) => (
              <li key={ev.value}>
                <Interruptor
                  id={`erp-handler-${ev.value}`}
                  rotulo={ev.label}
                  dica={<>Quando o ERP manda <code className={s.codigo}>{ev.value}</code>.</>}
                  ligado={handlers[ev.value] !== false}
                  aoMudar={(v) => setHandlers({ ...handlers, [ev.value]: v })}
                  testId={`erp-handler-${ev.value}`}
                />
                <details className={s.exemplo}>
                  <summary>Exemplo do que o ERP manda</summary>
                  <pre className={s.bloco} tabIndex={0} aria-label={`Exemplo do evento ${ev.value}`}>{ev.example}</pre>
                </details>
              </li>
            ))}
          </ul>
        </fieldset>
      </section>

      <div className={s.botoes}>
        <Botao onClick={submeter} carregando={salvar.isPending} data-testid="erp-salvar">
          Salvar integração ERP
        </Botao>
      </div>

      <section className={s.secao} aria-labelledby="erp-registros-titulo">
        <CartaoTopo
          id="erp-registros-titulo"
          nivel={3}
          titulo="Últimas chamadas"
          apoio="As 30 mais recentes, nos dois sentidos, com o erro quando falha."
        />
        {/* Com erro, a lista vazia diria "nenhuma chamada ainda": o erro fica no lugar dela. */}
        {registros.isError && logs === undefined ? (
          <ErroDeLeitura
            titulo="Não foi possível carregar as últimas chamadas"
            tentando={registros.isFetching}
            aoTentarDeNovo={() => void registros.refetch()}
          />
        ) : (
          <Tabela<ErpLog>
            rotulo="Últimas chamadas do ERP"
            linhas={logs ?? []}
            chave={(l) => l.id}
            colunas={colunasDoLog}
            carregando={!!carregandoLogs}
            vazio={
              <EstadoVazio
                compacto
                forma="tabela"
                nivelTitulo={4}
                oQueFalta="Nenhuma chamada ainda"
                porQueImporta="Cada envio ao ERP e cada chamada dele aparecem aqui."
                acao={null}
              />
            }
            celular={{
              titulo: (l) => l.event_type,
              detalhe: (l) => [direcao(l), quandoComHora(l.created_at), l.error_msg].filter(Boolean).join(" · "),
              lado: (l) => <SituacaoDoLog log={l} />,
            }}
            atributosDaLinha={() => ({ "data-testid": "erp-log-row" })}
            testId="erp-logs"
            className={s.tabelaNoCartao}
          />
        )}
      </section>

      <Confirmar
        aberto={trocandoToken}
        titulo={CONFIRMAR_TOKEN.titulo}
        descricao={CONFIRMAR_TOKEN.descricao}
        acao={CONFIRMAR_TOKEN.acao}
        aoConfirmar={trocarToken}
        aoFechar={() => setTrocandoToken(false)}
        testId="erp-trocar-token-confirmar"
      />
    </div>
  );
}

function SituacaoDoLog({ log }: { log: ErpLog }) {
  const st = SITUACAO_DO_LOG[log.status] ?? FALHOU;
  return <Estado tom={st.tom} rotulo={st.rotulo} />;
}
