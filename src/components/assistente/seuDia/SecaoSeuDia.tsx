import { Component, Suspense, lazy, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Aviso } from "@/components/via/Aviso";
import { Botao } from "@/components/via/Botao";
import { Esqueleto } from "@/components/via/Esqueleto";
import type { Classes } from "@/components/via/cx";
import type { MarcaDoDia } from "@/lib/assistente/aberturaDoDia";
import { pedirRascunho, type EstadoDoRascunho } from "@/lib/assistente/rascunho";
import {
  RODAPE_DESLIGAR, RODAPE_RELIGAR, TEXTO_DESLIGADO_SEM_USO, TEXTO_DIA_VAZIO, TEXTO_JANELA_FECHADA,
  rotaDaConversa, type Acao, type SeuDia,
} from "@/lib/assistente/seuDia";
import {
  ERRO_DO_CARTAO, ERRO_DO_RASCUNHO, TEXTO_ABRIR_CONVERSA, TEXTO_CARREGANDO, TEXTO_CARREGANDO_CARTAO, diaVazio,
  ehRotaDeConversa, saudacaoDeHoje,
} from "./regras";
import estilos from "./SeuDia.module.css";

const s = estilos as Classes<
  | "secao" | "sr" | "saudacao" | "vazio" | "linhas" | "linha" | "linhaTitulo" | "itens" | "item" | "itemTexto"
  | "itemTitulo" | "itemDetalhe" | "mais" | "acoes" | "rodape" | "desligado" | "cartaoTexto"
>;

// Os cartões vêm sob demanda: o painel monta acima das rotas, e sem isto eles e os hooks
// deles (o negócio, as etapas, a tarefa) entrariam no pacote principal de toda tela.
const carregarCartaoTarefa = () => import("./CartaoTarefa");
const carregarCartaoEtapa = () => import("./CartaoEtapa");
const CartaoTarefa = lazy(() => carregarCartaoTarefa().then((m) => ({ default: m.CartaoTarefa })));
const CartaoEtapa = lazy(() => carregarCartaoEtapa().then((m) => ({ default: m.CartaoEtapa })));

/** Adianta o cartão quando a pessoa chega ao botão (o ponteiro ou o foco): o clique já o encontra. */
function adiantarCartao(acao: Acao): void {
  const carregar = acao.tipo === "criar_tarefa" ? carregarCartaoTarefa : acao.tipo === "mover_etapa" ? carregarCartaoEtapa : null;
  // Aqui só adianta: a falha aparece quando o cartão abrir (LimiteDoCartao).
  carregar?.().catch(() => {});
}

/**
 * O cartão que não carregou (sem rede, ou o site mudou de versão desde que a página
 * abriu): o aviso fica no lugar dele, com o Fechar, e o resto do painel segue. Sem isto,
 * a falha subiria até a raiz do app, que não tem outro limite acima do painel.
 */
class LimiteDoCartao extends Component<{ aoFechar: () => void; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };

  static getDerivedStateFromError() {
    return { falhou: true };
  }

  render() {
    if (!this.state.falhou) return this.props.children;
    return (
      <Aviso
        tom="erro"
        compacto
        acao={
          <Botao variante="discreto" onClick={this.props.aoFechar} data-testid="seu-dia-cartao-fechar">
            Fechar
          </Botao>
        }
      >
        <span data-testid="seu-dia-cartao-erro">{ERRO_DO_CARTAO}</span>
      </Aviso>
    );
  }
}

export interface PropsDaSecaoSeuDia {
  seuDia: SeuDia | null;
  carregando: boolean;
  erro: Error | null;
  primeiroNome: string | null;
  desligado: MarcaDoDia["desligado"];
  /** Marca o uso, para o aoFechar: chamado antes de toda ação. */
  aoUsar: () => void;
  /** O rascunho vai no state, nunca na URL. */
  aoNavegar: (rota: string, opcoes?: { fecharPainel?: boolean; state?: EstadoDoRascunho }) => void;
  aoPerguntar: (pergunta: string) => void;
  /** "Não abrir sozinho" ou "Abrir sozinho todo dia". */
  aoAlternarAbertura: () => void;
}

/**
 * O "Seu dia" na tela inicial do painel (docs/spec-assistente-seu-dia.md, seções
 * 1a e 1b): a saudação, as linhas do dia com as ações e o rodapé da abertura.
 * Com erro, ou sem resumo, fica a saudação de hoje; carregando, um esqueleto.
 */
export function SecaoSeuDia(props: PropsDaSecaoSeuDia): JSX.Element {
  const { seuDia, carregando, erro, primeiroNome } = props;
  if (erro) return <SaudacaoDeHoje primeiroNome={primeiroNome} />;
  // Com dados, mostra os dados: a releitura de fundo não pisca o esqueleto.
  if (seuDia) return <DiaPronto {...props} seuDia={seuDia} />;
  if (carregando) return <EsqueletoDoDia />;
  return <SaudacaoDeHoje primeiroNome={primeiroNome} />;
}

function SaudacaoDeHoje({ primeiroNome }: { primeiroNome: string | null }) {
  return (
    <div className={s.secao} data-testid="seu-dia-saudacao-de-hoje">
      <h3 className={s.saudacao}>{saudacaoDeHoje(primeiroNome)}</h3>
    </div>
  );
}

/** A forma do conteúdo: a saudação e duas linhas com texto e um botão. */
function EsqueletoDoDia() {
  return (
    <div className={s.secao} aria-busy="true" data-testid="seu-dia-esqueleto">
      <span className={s.sr} role="status">
        {TEXTO_CARREGANDO}
      </span>
      <Esqueleto forma="texto" largura="72%" altura={26} />
      <div className={s.linhas}>
        {[0, 1].map((i) => (
          <div key={i} className={s.linha}>
            <Esqueleto forma="texto" largura="40%" altura={12} />
            <Esqueleto forma="texto" linhas={2} />
            <Esqueleto forma="bloco" largura={148} altura={44} raio="pilula" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * O que o rascunho deixou no item: a janela fechada (com o "Abrir conversa") ou o
 * erro. `focar`: o foco estava no botão do rascunho, que sai da tela.
 */
type Situacao = { tipo: "janela"; conversaId: string; focar: boolean } | { tipo: "erro"; texto: string };

/** O foco está em `dentro`, ou em lugar nenhum (no corpo da página)? */
function focoEm(dentro: Element | null | undefined): boolean {
  const ativo = document.activeElement;
  return !ativo || ativo === document.body || (!!dentro && dentro.contains(ativo));
}

type AcaoDeCartao = Extract<Acao, { tipo: "criar_tarefa" | "mover_etapa" }>;

/** O cartão aberto: um por vez, embaixo do item (ou da linha) da ação. */
type CartaoAberto = { alvo: string; chave: string; acao: AcaoDeCartao };

function DiaPronto({
  seuDia, desligado, aoUsar, aoNavegar, aoPerguntar, aoAlternarAbertura,
}: PropsDaSecaoSeuDia & { seuDia: SeuDia }) {
  const base = useId();
  const saudacao = useRef<HTMLHeadingElement>(null);
  // Os botões das ações: o Cancelar devolve o foco a quem abriu o cartão, e o
  // rascunho sabe se o foco ainda estava nele.
  const botoesDasAcoes = useRef(new Map<string, HTMLButtonElement>());
  const vivo = useRef(true);
  // Trava síncrona do rascunho: um pedido por vez.
  const pedindoAgora = useRef<string | null>(null);
  const [pedindo, setPedindo] = useState<string | null>(null);
  const [situacoes, setSituacoes] = useState<Record<string, Situacao>>({});
  const [cartao, setCartao] = useState<CartaoAberto | null>(null);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  const mudarSituacao = (alvo: string, situacao: Situacao | null) =>
    setSituacoes((atuais) => {
      const proximas = { ...atuais };
      if (situacao) proximas[alvo] = situacao;
      else delete proximas[alvo];
      return proximas;
    });

  const pedir = async (alvo: string, chave: string, conversaId: string) => {
    pedindoAgora.current = chave;
    setPedindo(chave);
    mudarSituacao(alvo, null);
    try {
      const resposta = await pedirRascunho(conversaId);
      // O painel fechou enquanto o rascunho vinha: não abre a conversa sozinho.
      if (!vivo.current) return;
      if ("janela_fechada" in resposta && resposta.janela_fechada) {
        // Quem foi para outro lugar enquanto esperava fica onde está.
        mudarSituacao(alvo, { tipo: "janela", conversaId, focar: focoEm(botoesDasAcoes.current.get(chave)) });
        return;
      }
      // Resposta sem texto não leva a conversa nenhuma: um campo vazio não ajuda.
      const texto = "rascunho" in resposta && typeof resposta.rascunho === "string" ? resposta.rascunho : "";
      if (texto.trim()) {
        const state: EstadoDoRascunho = { rascunho: { conversaId, texto } };
        aoNavegar(rotaDaConversa(conversaId), { fecharPainel: true, state });
      } else {
        mudarSituacao(alvo, { tipo: "erro", texto: ERRO_DO_RASCUNHO });
      }
    } catch (e) {
      if (!vivo.current) return;
      const texto = e instanceof Error && e.message.trim() ? e.message.trim() : ERRO_DO_RASCUNHO;
      mudarSituacao(alvo, { tipo: "erro", texto });
    } finally {
      pedindoAgora.current = null;
      if (vivo.current) setPedindo(null);
    }
  };

  const executar = (alvo: string, chave: string, acao: Acao) => {
    if (acao.tipo === "rascunho" && pedindoAgora.current) return;
    aoUsar();
    switch (acao.tipo) {
      case "navegar":
        aoNavegar(acao.rota, { fecharPainel: ehRotaDeConversa(acao.rota) });
        return;
      case "perguntar":
        aoPerguntar(acao.pergunta);
        return;
      case "rascunho":
        void pedir(alvo, chave, acao.conversaId);
        return;
      case "criar_tarefa":
      case "mover_etapa":
        setCartao((aberto) => (aberto?.chave === chave ? null : { alvo, chave, acao }));
        return;
    }
  };

  const idDoCartao = (chave: string) => `${base}-cartao-${chave}`;

  const fecharCartao = (chave: string, concluiu: boolean) => {
    // Só move o foco que estava no cartão (que vai sair da tela): quem foi para
    // outro lugar enquanto gravava fica onde está.
    const mover = focoEm(document.getElementById(idDoCartao(chave)));
    // Fecha só o cartão de quem chamou: um que terminou de gravar depois de outro
    // abrir não fecha o novo.
    setCartao((aberto) => (aberto?.chave === chave ? null : aberto));
    if (!mover) return;
    // Concluído, o item vai sumir da lista: o foco vai para o topo do Seu dia.
    if (concluiu) saudacao.current?.focus();
    else botoesDasAcoes.current.get(chave)?.focus();
  };

  const botoes = (alvo: string, acoes: Acao[], variante: "suave" | "contorno") =>
    acoes.map((acao, i) => {
      const chave = `${alvo}#${i}`;
      // Com a janela fechada, o rascunho dá lugar ao "Abrir conversa" do aviso.
      if (acao.tipo === "rascunho" && situacoes[alvo]?.tipo === "janela") return null;
      const deCartao = acao.tipo === "criar_tarefa" || acao.tipo === "mover_etapa";
      const aberto = deCartao && cartao?.chave === chave;
      return (
        <Botao
          key={chave}
          ref={(el: HTMLButtonElement | null) => {
            if (el) botoesDasAcoes.current.set(chave, el);
            else botoesDasAcoes.current.delete(chave);
          }}
          variante={variante}
          carregando={pedindo === chave}
          // Um rascunho por vez: o segundo abriria outra conversa por cima do primeiro.
          disabled={acao.tipo === "rascunho" && pedindo !== null && pedindo !== chave}
          aria-expanded={deCartao ? aberto : undefined}
          aria-controls={aberto ? idDoCartao(chave) : undefined}
          onPointerEnter={deCartao ? () => adiantarCartao(acao) : undefined}
          onFocus={deCartao ? () => adiantarCartao(acao) : undefined}
          onClick={() => executar(alvo, chave, acao)}
          // Com o cartão aberto (ou ainda carregando), Esc no botão que o abriu fecha só o cartão.
          onKeyDown={aberto ? (ev) => {
            if (ev.key !== "Escape" || ev.defaultPrevented) return;
            ev.preventDefault();
            fecharCartao(chave, false);
          } : undefined}
          data-testid="seu-dia-acao"
          data-tipo={acao.tipo}
        >
          {acao.rotulo}
        </Botao>
      );
    });

  const situacaoDe = (alvo: string) => {
    const situacao = situacoes[alvo];
    if (!situacao) return null;
    if (situacao.tipo === "erro") {
      return (
        <Aviso tom="erro" compacto>
          <span data-testid="seu-dia-erro-rascunho">{situacao.texto}</span>
        </Aviso>
      );
    }
    return (
      <Aviso
        tom="atencao"
        compacto
        acao={
          <Botao
            variante="contorno"
            // O botão do rascunho, que tinha o foco, saiu: o foco vem para cá.
            autoFocus={situacao.focar}
            onClick={() => {
              aoUsar();
              aoNavegar(rotaDaConversa(situacao.conversaId), { fecharPainel: true });
            }}
            data-testid="seu-dia-abrir-conversa"
          >
            {TEXTO_ABRIR_CONVERSA}
          </Botao>
        }
      >
        <span data-testid="seu-dia-janela-fechada">{TEXTO_JANELA_FECHADA}</span>
      </Aviso>
    );
  };

  const cartaoDe = (alvo: string) => {
    if (!cartao || cartao.alvo !== alvo) return null;
    const { acao, chave } = cartao;
    const cancelar = () => fecharCartao(chave, false);
    const concluir = () => fecharCartao(chave, true);
    return (
      // Com a chave, cada cartão começa com o próprio limite: a falha de um não passa ao próximo.
      <div
        key={chave}
        id={idDoCartao(chave)}
        // Esc no "Carregando…" ou no aviso de erro fecha só o cartão (os cartões tratam o próprio Esc).
        onKeyDown={(ev) => {
          if (ev.key !== "Escape" || ev.defaultPrevented) return;
          ev.preventDefault();
          cancelar();
        }}
      >
        <LimiteDoCartao aoFechar={cancelar}>
          <Suspense
            fallback={
              <p className={s.cartaoTexto} role="status">
                {TEXTO_CARREGANDO_CARTAO}
              </p>
            }
          >
            {acao.tipo === "criar_tarefa" ? (
              <CartaoTarefa titulo={acao.rotulo} sugestao={acao.sugestao} aoCancelar={cancelar} aoConcluir={concluir} />
            ) : (
              <CartaoEtapa
                titulo={acao.rotulo}
                negocioId={acao.negocioId}
                funilId={acao.funilId}
                etapaId={acao.etapaId}
                // A janela do negócio é modal: o painel fecha para ela, em qualquer largura.
                aoNavegar={(rota) => {
                  aoUsar();
                  aoNavegar(rota, { fecharPainel: true });
                }}
                aoCancelar={cancelar}
                aoConcluir={concluir}
              />
            )}
          </Suspense>
        </LimiteDoCartao>
      </div>
    );
  };

  return (
    <div className={s.secao} data-testid="seu-dia">
      <h3 ref={saudacao} tabIndex={-1} className={s.saudacao}>
        {seuDia.saudacao}
      </h3>
      {diaVazio(seuDia) ? (
        <p className={s.vazio} data-testid="seu-dia-vazio">
          {TEXTO_DIA_VAZIO}
        </p>
      ) : null}
      {seuDia.linhas.length > 0 ? (
        // Nomes de clientes e de negócios: a telemetria não leva o rótulo dos cliques daqui.
        <div className={s.linhas} data-via-mask>
          {seuDia.linhas.map((linha) => {
            const alvoDaLinha = `linha:${linha.tipo}`;
            // A lista mostra só os primeiros: o resto fica nas ações da linha ("Ver conversas").
            const mais = (linha.total ?? linha.itens.length) - linha.itens.length;
            return (
              <div key={linha.tipo} className={s.linha} data-testid="seu-dia-linha" data-tipo={linha.tipo}>
                <h4 className={s.linhaTitulo}>{linha.titulo}</h4>
                {linha.itens.length > 0 ? (
                  <ul className={s.itens}>
                    {linha.itens.map((item) => {
                      const alvo = `item:${linha.tipo}:${item.id}`;
                      return (
                        <li key={item.id} className={s.item} data-testid="seu-dia-item">
                          <div className={s.itemTexto}>
                            <p className={s.itemTitulo}>{item.titulo}</p>
                            {item.detalhe ? <p className={s.itemDetalhe}>{item.detalhe}</p> : null}
                          </div>
                          {item.acoes.length > 0 ? (
                            // O grupo leva o nome do item: "Sugerir resposta" de quem.
                            <div className={s.acoes} role="group" aria-label={item.titulo}>
                              {botoes(alvo, item.acoes, "suave")}
                            </div>
                          ) : null}
                          {situacaoDe(alvo)}
                          {cartaoDe(alvo)}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {mais > 0 ? (
                  <p className={s.mais} data-testid="seu-dia-mais">
                    Mais {mais}.
                  </p>
                ) : null}
                {linha.acoes.length > 0 ? (
                  <div className={s.acoes} role="group" aria-label={linha.titulo}>
                    {botoes(alvoDaLinha, linha.acoes, "contorno")}
                  </div>
                ) : null}
                {situacaoDe(alvoDaLinha)}
                {cartaoDe(alvoDaLinha)}
              </div>
            );
          })}
        </div>
      ) : null}
      <div className={s.rodape}>
        {desligado === "sem_uso" ? (
          <p className={s.desligado} data-testid="seu-dia-desligado-sem-uso">
            {TEXTO_DESLIGADO_SEM_USO}
          </p>
        ) : null}
        <Botao variante="discreto" onClick={aoAlternarAbertura} data-testid="seu-dia-rodape">
          {desligado ? RODAPE_RELIGAR : RODAPE_DESLIGAR}
        </Botao>
      </div>
    </div>
  );
}
