import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ChevronDown, Copy, Pencil, Plus, RefreshCw, Send, Trash2, X } from "lucide-react";
import {
  Aviso, Botao, BotaoIcone, Cartao, CartaoTopo, Esqueleto, Estado, EstadoVazio, Recolhivel, Selo, Tabela, cx,
  type ColunaDaTabela,
} from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { Confirmar } from "@/components/settings/Confirmar";
import { ErroDeLeitura } from "@/components/settings/integracoes/ErroDeLeitura";
import {
  useDeleteWebhookEndpoint, useRegenerateWebhookSecret, useTestWebhookEndpoint, useWebhookEndpoints,
  type EndpointInput, type WebhookEndpoint,
} from "@/hooks/useWebhooks";
import { DURACAO_DO_DESTAQUE } from "@/hooks/useResultadoNaLista";
import { dataCurta, quandoComHora } from "@/lib/format";
import { Entregas } from "./webhooks/Entregas";
import { FormularioDestino } from "./webhooks/FormularioDestino";
import { Receber } from "./webhooks/Receber";
import { DESTINO_VAZIO, ICONE_MENU, contagem, copiar, formatoDe, s } from "./webhooks/pecas";
import { CONFIRMAR_SEGREDO, CONFIRMAR_TESTE } from "./webhooks/textos";

/**
 * Configurações › Integrações › Webhooks (o corpo do cartão; o cartão é da IntegrationsTab).
 *
 * A ponte com as outras soluções do Viver de IA, n8n, Make ou qualquer sistema:
 * - Enviar: os destinos que recebem os eventos do CRM, na Tabela. A linha abre o
 *   detalhe (o segredo e as últimas entregas, com o que foi enviado e o reenvio); o
 *   "..." tem testar, editar e excluir. O formato Receita (RECEITAS.md) entrega a
 *   qualquer API documentada: a receita diz a autenticação, os passos e o mapeamento;
 *   a tela valida, mostra a prévia e guarda o segredo no cofre.
 * - Receber: uma chave por sistema que manda dados para o CRM, com o endereço, os
 *   exemplos de corpo e o registro das chamadas.
 */

const nomeDaReceita = (d: WebhookEndpoint) =>
  d.format === "receita" && d.recipe && typeof d.recipe === "object" && !Array.isArray(d.recipe)
    ? String((d.recipe as { nome?: unknown }).nome ?? "")
    : "";

function SeloDoFormato({ destino }: { destino: WebhookEndpoint }) {
  if (destino.format === "painel_preditivo") return <Selo tom="lilas" compacto>Painel Preditivo</Selo>;
  if (destino.format === "receita") {
    const nome = nomeDaReceita(destino);
    return <Selo tom="areia" compacto>{nome ? `Receita · ${nome}` : "Receita"}</Selo>;
  }
  return <Selo compacto>Padrão</Selo>;
}

/** Ativo, desativado ou falhando: o texto diz, a cor reforça. */
function SituacaoDoDestino({ destino }: { destino: WebhookEndpoint }) {
  if (!destino.is_active) return <Estado tom="neutro" rotulo="Desativado" />;
  if (destino.consecutive_failures >= 3) {
    return <Estado tom="atencao" rotulo={contagem(destino.consecutive_failures, "falha seguida", "falhas seguidas")} />;
  }
  return <Estado tom="sucesso" rotulo="Ativo" />;
}

const eventosDoDestino = (d: WebhookEndpoint) =>
  d.events.includes("*") ? "Todos os eventos" : contagem(d.events.length, "evento", "eventos");

const ultimaEntrega = (d: WebhookEndpoint) =>
  d.last_success_at ? quandoComHora(d.last_success_at) : "Nenhuma ainda";

/**
 * A última entrega numa frase: a coluna some abaixo de 1440 px, e o detalhe e o celular a
 * mostram. O detalhe usa o dia e a hora; o celular, o dia curto (a linha corta no fim).
 */
const fraseDaUltimaEntrega = (d: WebhookEndpoint, data: (instante: string) => string = quandoComHora) =>
  `Última entrega: ${d.last_success_at ? data(d.last_success_at) : "nenhuma ainda"}`;

/** A linha do destino na lista: o `tr` no computador, o `li` no celular. */
function linhaDoDestino(caixa: HTMLElement | null, id: string): HTMLElement | null {
  return Array.from(caixa?.querySelectorAll<HTMLElement>("[data-chave]") ?? []).find((el) => el.getAttribute("data-chave") === id) ?? null;
}

/**
 * A linha salva brilha e apaga em DURACAO_DO_DESTAQUE, como nas Cadências. Salvar a mesma
 * de novo acende outra vez: ainda acesa, ela apaga e volta depois de um quadro, para o
 * brilho e a rolagem recomeçarem.
 */
function useDestaqueDoSalvo() {
  const [destaque, setDestaque] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  const agora = useRef(destaque);
  agora.current = destaque;

  const destacar = useCallback((id: string) => {
    const acender = () => {
      setDestaque(id);
      setVez((v) => v + 1);
    };
    if (agora.current === id) {
      setDestaque(null);
      window.setTimeout(acender, 50);
    } else acender();
  }, []);

  useEffect(() => {
    if (vez === 0) return;
    const relogio = window.setTimeout(() => setDestaque(null), DURACAO_DO_DESTAQUE);
    return () => window.clearTimeout(relogio);
  }, [vez]);

  return { destaque, destacar };
}

/** O segredo do destino: ver, copiar e trocar (com a pergunta antes, INT-18). */
function SegredoDoDestino({ destino }: { destino: WebhookEndpoint }) {
  const [ver, setVer] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const regenerar = useRegenerateWebhookSecret();

  // O segredo novo aparece na hora: sem aviso de sucesso. Na falha, avisa e relança,
  // para a confirmação ficar aberta.
  const trocar = async () => {
    try {
      await regenerar.mutateAsync(destino.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível trocar o segredo.");
      throw e;
    }
  };

  return (
    <div className={s.pilha}>
      <div className={s.segredo}>
        <span className={s.rotulo} id={`wh-segredo-${destino.id}`}>
          {destino.format === "painel_preditivo" ? "Segredo (cabeçalho x-webhook-secret)" : "Segredo da assinatura"}
        </span>
        <code className={s.valorSegredo} aria-labelledby={`wh-segredo-${destino.id}`} data-testid="webhook-segredo">
          {ver ? destino.secret : `${destino.secret.slice(0, 6)}••••••`}
        </code>
        <Botao variante="discreto" tamanho="compacto" onClick={() => setVer((v) => !v)}>
          {ver ? "Ocultar" : "Mostrar"}
        </Botao>
        <BotaoIcone
          rotulo="Copiar o segredo"
          variante="discreto"
          tamanho="compacto"
          icone={<Copy size={18} strokeWidth={1.5} />}
          onClick={() => copiar(destino.secret, "Segredo copiado.")}
        />
        <Botao
          variante="contorno"
          tamanho="compacto"
          icone={<RefreshCw size={18} strokeWidth={1.5} />}
          onClick={() => setTrocando(true)}
          data-testid="webhook-trocar-segredo"
        >
          Trocar
        </Botao>
      </div>
      <Confirmar
        aberto={trocando}
        titulo={CONFIRMAR_SEGREDO.titulo}
        descricao={CONFIRMAR_SEGREDO.descricao}
        acao={CONFIRMAR_SEGREDO.acao}
        aoConfirmar={trocar}
        aoFechar={() => setTrocando(false)}
        testId="webhook-trocar-segredo-confirmar"
      />
    </div>
  );
}

/** O detalhe do destino aberto na lista: o alerta de falhas, o segredo e as últimas entregas. */
function DetalheDoDestino({ destino, aoFechar }: { destino: WebhookEndpoint; aoFechar: () => void }) {
  const [verEntregas, setVerEntregas] = useState(false);
  const botaoEntregas = useRef<HTMLButtonElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const receita = destino.format === "receita";

  // Quem abriu pela lista (mouse ou teclado) chega ao detalhe, que fica embaixo dela.
  useEffect(() => {
    titulo.current?.focus();
  }, [destino.id]);

  return (
    <Cartao tom="canvas" recheio="compacto" ariaLabelledby="wh-detalhe-titulo" data-testid="webhook-detalhe">
      <div className={s.pilha}>
        <div className={s.detalheTopo}>
          <div className={s.celulaDupla}>
            <h4 id="wh-detalhe-titulo" ref={titulo} tabIndex={-1} className={s.detalheTitulo}>{destino.name}</h4>
            <span className={s.celulaApoio}>{destino.url}</span>
          </div>
          <BotaoIcone
            rotulo="Fechar o detalhe"
            variante="discreto"
            tamanho="compacto"
            icone={<X size={18} strokeWidth={1.5} />}
            onClick={aoFechar}
          />
        </div>
        <div className={s.acoes}>
          <SeloDoFormato destino={destino} />
          <SituacaoDoDestino destino={destino} />
          <span className={s.meta}>{eventosDoDestino(destino)}</span>
          <span className={s.meta} data-testid="webhook-detalhe-ultima-entrega">{fraseDaUltimaEntrega(destino)}</span>
        </div>

        {destino.consecutive_failures >= 3 && (
          <Aviso tom="atencao" compacto>
            {destino.consecutive_failures} entregas seguidas falharam. Veja a resposta do destino nas últimas entregas.
          </Aviso>
        )}

        {/* A receita autentica pelo cofre: o segredo de assinatura não vale para ela. */}
        {!receita && <SegredoDoDestino destino={destino} />}

        <div>
          <Botao
            ref={botaoEntregas}
            variante="discreto"
            tamanho="compacto"
            icone={<ChevronDown size={18} strokeWidth={1.5} style={{ transform: verEntregas ? "rotate(180deg)" : undefined }} />}
            aria-expanded={verEntregas}
            onClick={() => setVerEntregas((v) => !v)}
          >
            Últimas entregas
          </Botao>
        </div>
        {verEntregas && (
          <Entregas
            endpointId={destino.id}
            formato={formatoDe(destino.format)}
            voltarParaSecao={() => botaoEntregas.current?.focus()}
          />
        )}
      </div>
    </Cartao>
  );
}

/** A leitura dos destinos que falhou: o erro fica no lugar da lista (vazia, ela diria "nenhum destino"). */
type ErroDosDestinos = { tentando: boolean; tentarDeNovo: () => void };

/** Enviar: os destinos na Tabela, o formulário (novo ou em edição) e o detalhe do aberto. */
function Destinos({ destinos, erro }: { destinos: WebhookEndpoint[]; erro: ErroDosDestinos | null }) {
  const testar = useTestWebhookEndpoint();
  const excluir = useDeleteWebhookEndpoint();
  const [formulario, setFormulario] = useState<EndpointInput | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [testandoReceita, setTestandoReceita] = useState<WebhookEndpoint | null>(null);
  const [excluindo, setExcluindo] = useState<WebhookEndpoint | null>(null);
  const { destaque, destacar } = useDestaqueDoSalvo();
  const secao = useRef<HTMLElement>(null);
  const botaoNovo = useRef<HTMLButtonElement>(null);
  // De onde o formulário abriu (null: "Novo destino"; o id: o "..." da linha): o foco volta para lá.
  const origem = useRef<string | null>(null);
  const devolverFoco = useRef(false);
  // "Editar" no "...": o menu, ao fechar, não puxa o foco de volta para ele.
  const editandoPeloMenu = useRef(false);
  const destinoAberto = destinos.find((d) => d.id === aberto) ?? null;

  // Fechou (Cancelar, Salvar ou Esc): o foco volta a quem abriu. A linha que sumiu
  // (excluída em outra aba) devolve ao "Novo destino".
  useEffect(() => {
    if (formulario || !devolverFoco.current) return;
    devolverFoco.current = false;
    const id = origem.current;
    const menu = id ? linhaDoDestino(secao.current, id)?.querySelector<HTMLElement>('[data-testid="webhook-acoes"]') : null;
    (menu ?? botaoNovo.current)?.focus();
  }, [formulario]);

  const abrirNovo = () => {
    origem.current = null;
    setFormulario(DESTINO_VAZIO);
  };

  const fecharFormulario = () => {
    devolverFoco.current = true;
    setFormulario(null);
  };

  // O "X" do detalhe devolve o foco ao botão da linha, que continua na lista.
  const fecharDetalhe = () => {
    if (aberto) linhaDoDestino(secao.current, aberto)?.querySelector<HTMLElement>("button")?.focus();
    setAberto(null);
  };

  // O teste não muda nada na lista: o aviso diz o resultado.
  const rodarTeste = async (destino: WebhookEndpoint) => {
    try {
      const r = await testar.mutateAsync(destino.id);
      toast.success(destino.format === "receita"
        ? `A receita rodou até o fim (último passo ${r.status_code ? `HTTP ${r.status_code}` : "sem resposta"}). Veja o passo a passo nas últimas entregas.`
        : `O destino aceitou o teste (HTTP ${r.status_code}).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "O destino não aceitou o teste.");
    }
  };

  // A linha some na hora: sem aviso de sucesso. Na falha, avisa e relança (a pergunta fica).
  const confirmarExclusao = async () => {
    if (!excluindo) return;
    try {
      await excluir.mutateAsync(excluindo.id);
      if (aberto === excluindo.id) setAberto(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir.");
      throw e;
    }
  };

  const editar = (d: WebhookEndpoint) => {
    origem.current = d.id;
    editandoPeloMenu.current = true;
    setFormulario({
      id: d.id, name: d.name, url: d.url, events: d.events, format: formatoDe(d.format), is_active: d.is_active,
      recipe: d.recipe ? JSON.stringify(d.recipe, null, 2) : "",
    });
  };

  const colunas: ColunaDaTabela<WebhookEndpoint>[] = [
    {
      id: "destino",
      titulo: "Destino",
      principal: true,
      celula: (d) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{d.name}</span>
          <span className={s.celulaApoio}>{d.url}</span>
        </span>
      ),
    },
    { id: "formato", titulo: "Formato", celula: (d) => <SeloDoFormato destino={d} /> },
    { id: "eventos", titulo: "Eventos", celula: (d) => <span className={s.meta}>{eventosDoDestino(d)}</span> },
    { id: "situacao", titulo: "Situação", celula: (d) => <SituacaoDoDestino destino={d} /> },
    { id: "ultima", titulo: "Última entrega", esconderAbaixoDe: 1440, celula: (d) => <span className={s.meta}>{ultimaEntrega(d)}</span> },
  ];

  return (
    <section ref={secao} className={s.secao} aria-labelledby="wh-enviar-titulo" data-testid="webhooks-enviar">
      <CartaoTopo
        id="wh-enviar-titulo"
        nivel={3}
        titulo="Enviar eventos a outros sistemas"
        apoio="Cada destino recebe os eventos do CRM que você escolher."
        acao={
          formulario ? null : (
            <Botao
              ref={botaoNovo}
              variante="contorno"
              tamanho="compacto"
              icone={<Plus size={18} strokeWidth={1.5} />}
              onClick={abrirNovo}
              data-testid="webhook-new-endpoint"
            >
              Novo destino
            </Botao>
          )
        }
      />

      {formulario && (
        <FormularioDestino
          // Trocar de destino em edição começa o formulário do zero.
          key={formulario.id ?? "novo"}
          inicial={formulario}
          onFechar={fecharFormulario}
          aoSalvar={destacar}
        />
      )}

      {erro ? (
        <ErroDeLeitura titulo="Não foi possível carregar os destinos" tentando={erro.tentando} aoTentarDeNovo={erro.tentarDeNovo} />
      ) : (
        <Tabela<WebhookEndpoint>
          rotulo="Destinos"
          linhas={destinos}
          chave={(d) => d.id}
          colunas={colunas}
          destaque={destaque}
          aoAbrir={(d) => setAberto((atual) => (atual === d.id ? null : d.id))}
          apagada={(d) => !d.is_active}
          vazio={
            formulario ? null : (
              <EstadoVazio
                compacto
                forma="tabela"
                nivelTitulo={4}
                oQueFalta="Nenhum destino cadastrado"
                porQueImporta="Com um destino, os eventos do CRM chegam ao n8n, ao Make ou a outra solução."
                acao={null}
              />
            )
          }
          acoes={(d) => (
            <MenuDaLinha
              rotulo={`Ações para ${d.name}`}
              testId="webhook-acoes"
              aoFecharFoco={(evento) => {
                // "Editar" já levou o foco ao nome, no formulário: ele fica lá.
                if (!editandoPeloMenu.current) return;
                editandoPeloMenu.current = false;
                evento.preventDefault();
                secao.current?.querySelector<HTMLElement>("#wh-nome")?.focus({ preventScroll: true });
              }}
            >
              <DropdownMenuItem
                onSelect={() => (d.format === "receita" ? setTestandoReceita(d) : void rodarTeste(d))}
                disabled={testar.isPending}
                data-testid="webhook-testar"
              >
                <Send className={ICONE_MENU} strokeWidth={1.5} />
                Testar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => editar(d)} data-testid="webhook-editar">
                <Pencil className={ICONE_MENU} strokeWidth={1.5} />
                Editar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setExcluindo(d)} data-testid="webhook-excluir">
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
                Excluir
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{
            titulo: (d) => d.name,
            // A linha é uma só e corta no fim: a última entrega (o dia curto) vem antes dos eventos.
            detalhe: (d) => [fraseDaUltimaEntrega(d, dataCurta), eventosDoDestino(d), d.url].join(" · "),
            lado: (d) => <SituacaoDoDestino destino={d} />,
          }}
          // `data-aberto` marca a linha do detalhe embaixo (o fundo e a barra vêm do pecas.module.css).
          atributosDaLinha={(d) => ({ "data-testid": "webhook-endpoint", "data-aberto": d.id === aberto ? "" : undefined })}
          testId="webhook-destinos"
          className={cx(s.tabelaNoCartao, s.destinos)}
        />
      )}

      {destinoAberto && <DetalheDoDestino key={destinoAberto.id} destino={destinoAberto} aoFechar={fecharDetalhe} />}

      {/* O que só quem programa o destino precisa: fechado e depois da lista, para não pesar a
          tela do dono nem parecer o título dela. */}
      <Recolhivel
        titulo="Para quem programa o destino"
        superficie="nenhuma"
        className={s.recolhivelNaSecao}
        data-testid="webhooks-para-quem-programa"
      >
        <p className={s.texto}>
          Cada entrega leva os cabeçalhos X-FlowCRM-Event, X-FlowCRM-Timestamp e X-FlowCRM-Signature (sha256 do HMAC de
          "timestamp.corpo" com o segredo). Se o destino não responder 2xx, o CRM tenta de novo em 1 min, 5 min, 30 min, 2 h
          e 12 h.
        </p>
      </Recolhivel>

      <Confirmar
        aberto={!!testandoReceita}
        titulo={CONFIRMAR_TESTE.titulo}
        descricao={CONFIRMAR_TESTE.descricao}
        acao={CONFIRMAR_TESTE.acao}
        aoConfirmar={() => (testandoReceita ? rodarTeste(testandoReceita) : undefined)}
        aoFechar={() => setTestandoReceita(null)}
        testId="webhook-testar-confirmar"
      />
      <Confirmar
        aberto={!!excluindo}
        titulo={excluindo ? `Excluir o destino "${excluindo.name}"?` : ""}
        descricao="Os próximos eventos deixam de ser enviados para este endereço e o histórico de entregas dele é apagado. Quem recebe não é avisado."
        acao="Excluir destino"
        aoConfirmar={confirmarExclusao}
        aoFechar={() => setExcluindo(null)}
        testId="webhook-excluir-confirmar"
      />
    </section>
  );
}

export default function WebhooksSettings() {
  const { data: destinos, isLoading, isError, isFetching, refetch } = useWebhookEndpoints();

  if (isLoading) return <Esqueleto forma="bloco" altura={160} rotulo="Carregando os webhooks" />;

  return (
    <div className={s.secoes} data-testid="webhooks-corpo">
      <Destinos
        destinos={destinos ?? []}
        erro={isError && destinos === undefined ? { tentando: isFetching, tentarDeNovo: () => void refetch() } : null}
      />
      <Receber />

      {/* A Implementação (no código, o Studio: receita, eventos) é da equipe; o dono conecta pelo cartão "Sistemas da sua empresa". */}
      <p className={s.texto}>
        <Link to="/integracoes/implementacao" className={s.link} data-testid="webhooks-link-studio">
          Implementação (equipe técnica)
        </Link>
      </p>
    </div>
  );
}
