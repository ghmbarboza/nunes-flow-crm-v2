import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  CabecalhoConversa, Compositor, ConteudoDaConversa, ID_AVATAR_CHAT, ID_PAINEL_CHAT, ListaDeMensagens, PainelSaber,
  classesDaConversa as s, type ItemDoPainel,
} from "@/components/conversa";
import { medirSimbolo, movimentoReduzido, rolarAteEMedir, useVooSimbolo } from "@/components/via/simbolo";
import { useTemporizadores } from "@/components/setup/conversa/temporizadores";
import { AJUDA_VIVER_DE_IA, type ContatoDaAjuda } from "@/lib/ajuda";
import { FaixaDoPasso } from "./FaixaDoPasso";
import { GuiaEmVideo } from "@/components/guia/GuiaEmVideo";
// O alvo do voo: o botão da assistente, no canto de baixo à direita.
import { pontoDoCanto } from "@/components/assistente/posicaoDoCanto";
import { guiaDoSistema } from "@/lib/guias";
import { TEXTOS, mensagemParaAEquipe } from "./textos";
import { useJornadaConexao, type MensagemConexao, type RetornoDaAutorizacao } from "./useJornadaConexao";
import type { ServicosConexao } from "./servicos";

/**
 * A conversa de conectar o sistema da empresa, na mesma moldura do onboarding:
 * o painel "O que eu já sei" à direita (em cima, no celular) e o chat. O
 * cabeçalho é o do onboarding: o rosto da assistente, com o anel enquanto ela
 * escreve ou trabalha, e o que ela está fazendo no texto embaixo do nome
 * ("trabalhando…", "conexão pronta"). Ele ganha a faixa do passo com "Precisa
 * de ajuda?". Os cartões são tocáveis; escrever continua valendo.
 *
 * Coreografia: o símbolo sai do canto (onde mora o botão da assistente), voa
 * até o avatar e o chat abre a partir dele. No fim, o chat se recolhe no
 * avatar, o símbolo pousa nele com o check (o rosto e o chat saem no mesmo
 * quadro), volta voando para o canto e a plataforma aparece. Com movimento
 * reduzido, nada disso: abre e sai direto.
 */

/** Mira 60 ms, voo até o avatar 860 ms, abertura do chat 660 ms, recolhimento 520 ms. */
const TEMPOS = { mira: 60, voo: 860, abre: 660, fecha: 520 } as const;

/**
 * `saiu`: o chat já se recolheu e o símbolo pousou no avatar. O rosto e o disco
 * branco em que o chat se recolheu somem, para não ficar uma assistente para trás
 * enquanto o símbolo volta ao canto. Fora do `aberto`, tudo espera do mesmo jeito.
 */
type FaseChat = "espera" | "abrindo" | "aberto" | "fechando" | "saiu";

function origemNoPainel(): string | null {
  const a = medirSimbolo(ID_AVATAR_CHAT);
  const painel = typeof document !== "undefined" ? document.getElementById(ID_PAINEL_CHAT) : null;
  if (!a || !painel) return null;
  const r = painel.getBoundingClientRect();
  return `${Math.round(a.x - r.left)}px ${Math.round(a.y - r.top)}px`;
}

export interface PropsConversaConexao {
  servicos: ServicosConexao;
  orgId: string;
  ferramentaId: string | null;
  nome: string | null;
  empresa: string | null;
  retorno?: RetornoDaAutorizacao | null;
  aoTrocarFerramenta?: (id: string) => void;
  aoLimparRetorno?: () => void;
  /** Depois do recolhimento: a página volta para a plataforma. */
  onTerminar: () => void;
  /** Sair direto para outra tela (a planilha vai para Contatos). */
  aoIrPara?: (rota: string) => void;
  atraso?: number;
  esperaGravacao?: number;
  esperaNovaTentativa?: number;
  contato?: ContatoDaAjuda;
  /** Quanto tempo parado num cartão antes do lembrete (ms); 0 desliga. */
  esperaParado?: number;
  /** É celular (o padrão vem da largura da tela): no aplicativo do Bling, ela sugere o computador. */
  celular?: boolean;
  agora?: () => Date;
}

/** Celular: a tela estreita do chat (abaixo de 600 px). */
const ehCelular = () => typeof window !== "undefined" && !!window.matchMedia?.("(max-width: 599px)")?.matches;

export function ConversaConexao(props: PropsConversaConexao) {
  const { onTerminar, contato = AJUDA_VIVER_DE_IA } = props;
  const voo = useVooSimbolo();
  const vooRef = useRef(voo);
  vooRef.current = voo;
  const t = useTemporizadores();
  const [chat, setChat] = useState<FaseChat>(() => (movimentoReduzido() ? "aberto" : "espera"));
  const [origem, setOrigem] = useState("40px 36px");

  const terminarRef = useRef(onTerminar);
  terminarRef.current = onTerminar;
  const saindo = useRef(false);
  const sair = () => {
    if (saindo.current) return;
    saindo.current = true;
    if (movimentoReduzido()) { terminarRef.current(); return; }
    const rodada = t.geracao();
    void (async () => {
      await rolarAteEMedir(ID_AVATAR_CHAT);
      if (t.geracao() !== rodada) return;
      const o = origemNoPainel();
      if (o) setOrigem(o);
      setChat("fechando");
      t.depois(() => {
        void (async () => {
          const avatar = medirSimbolo(ID_AVATAR_CHAT);
          if (avatar) {
            // No mesmo render: o símbolo aparece onde o rosto estava, e o rosto e o disco
            // do chat recolhido saem (o símbolo, de 40, cobre o disco: nada pisca).
            vooRef.current.pousar(avatar, "check");
            setChat("saiu");
            await vooRef.current.voar(pontoDoCanto(), { duracaoMs: TEMPOS.voo, estado: "acordada" });
            vooRef.current.soltar({ desvanecer: true });
          }
          terminarRef.current();
        })();
      }, TEMPOS.fecha);
    })();
  };

  // "Ver em vídeo" (no passo a passo, no lembrete ou na ajuda): cada pedido abre o guia em vídeo.
  const [pedidoVideo, setPedidoVideo] = useState(0);
  const [celular] = useState(() => props.celular ?? ehCelular());
  const conversa = useJornadaConexao({
    ...props, contato, celular, iniciar: chat === "aberto", aoTerminar: sair, aoPedirVideo: () => setPedidoVideo((n) => n + 1),
  });
  const { carregando, mensagens, pergunta, digitando, simbolo, ativos, escolhidos, ocupado, passo, sistema, painel, ultimoErro, ajudaAberta, aguardando, jaLigada, desligada } = conversa;

  // A chegada: o símbolo sai do canto, voa até o avatar e o chat abre dele.
  useEffect(() => {
    if (movimentoReduzido()) return;
    const rodada = t.geracao();
    t.depois(() => {
      void (async () => {
        const alvo = await rolarAteEMedir(ID_AVATAR_CHAT);
        if (t.geracao() !== rodada) return;
        if (!alvo) { setChat("aberto"); return; }
        const o = origemNoPainel();
        if (o) setOrigem(o);
        vooRef.current.pousar(pontoDoCanto(), "acordada");
        await vooRef.current.voar(alvo, { duracaoMs: TEMPOS.voo, estado: "acordada" });
        if (t.geracao() !== rodada) return;
        vooRef.current.soltar({ desvanecer: true });
        setChat("abrindo");
        t.depois(() => setChat("aberto"), TEMPOS.abre);
      })();
    }, TEMPOS.mira);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trabalhando = simbolo === "carregando";
  // O anel do rosto acende enquanto ela escreve ou trabalha (lê o manual, confere).
  const escrevendo = digitando || trabalhando;
  // O cabeçalho segue a linha: desligada não está "pronta", mesmo com a conversa antiga parada no fim (C13).
  // No fim, só depois de ligar (antes vem a pergunta do que a IA faz).
  const pronta = !desligada && ((passo === "fim" && !!conversa.jornada.ativada) || jaLigada);
  const estado = digitando ? "digitando…" : trabalhando ? "trabalhando…" : desligada ? "conexão desligada" : pronta ? "conexão pronta" : "online";

  const feitos = painel.filter((p) => p.valor).length;
  const ultimoFeito = [...painel].reverse().find((p) => p.valor);
  const agora = conversa.passoVisivel;
  const atual = painel.find((p) => !p.valor && p.passo === agora);
  const trocar = () => {
    conversa.setAjudaAberta(false);
    conversa.trocarSistema();
  };
  const itens: ItemDoPainel[] = painel.map((p) => ({
    chave: p.passo,
    rotulo: p.rotulo,
    situacao: p.valor ? "feito" : p.passo === agora ? "atual" : "pendente",
    estado: p.valor ?? (p.passo === agora ? "Agora" : "Ainda não"),
    // O sistema que veio do convite pode não ser esse: "Trocar", enquanto nada foi guardado.
    // A descrição acessível diz o que troca ("Trocar" sozinho não diz).
    ...(p.passo === "sistema" && conversa.podeTrocar
      ? { acao: { rotulo: TEXTOS.trocar, onClick: trocar, testid: "conexao-painel-trocar", descricao: "Trocar o sistema" } }
      : {}),
  }));

  // Foco: um cartão esperando toque leva o foco; senão, o campo. Depois de uma
  // resposta escrita com o mesmo cartão ainda esperando, o foco fica no campo
  // (quem escreveu continua escrevendo).
  const cartaoAtivo = ativos.length > 0;
  const ativosAoEscrever = useRef<string | null>(null);
  const chaveAtivos = ativos.join(",");
  const focarCampo = chat === "aberto" && (!cartaoAtivo || ativosAoEscrever.current === chaveAtivos);
  const enviarTexto = (valor: string) => {
    ativosAoEscrever.current = chaveAtivos;
    conversa.enviarTexto(valor);
  };

  // O rolo segue a conversa: cada mensagem nova leva ao fim. Um cartão que acabou de
  // chegar e é mais alto que o chat (o de ganhos, no celular) fica com o começo à vista.
  const primeiroAtivo = ativos[0] ?? null;
  // Os cartões que já ganharam o começo à vista: o passo a passo volta a esperar a cada parte, e aí o que importa é a parte de agora (o fim).
  const ativosVistos = useRef(new Set<string>());
  useEffect(() => {
    const rolo = document.getElementById(ID_PAINEL_CHAT)?.querySelector<HTMLElement>(`.${s.rolo}`);
    if (!rolo) return;
    const novoAtivo = !!primeiroAtivo && !ativosVistos.current.has(primeiroAtivo);
    if (primeiroAtivo) ativosVistos.current.add(primeiroAtivo);
    const el = novoAtivo ? document.querySelector<HTMLElement>(`[data-mensagem="${primeiroAtivo}"]`) : null;
    if (el && el.offsetHeight > rolo.clientHeight * 0.7) {
      rolo.scrollTop += el.getBoundingClientRect().top - rolo.getBoundingClientRect().top - 8;
      return;
    }
    // column-reverse: o fim da conversa é o scrollTop 0.
    rolo.scrollTop = 0;
  }, [mensagens.length, primeiroAtivo, digitando]);

  const renderConteudo = (m: MensagemConexao) => {
    if (!m.conteudo) return null;
    const ativo = ativos.includes(m.id);
    const ehAndamento = m.conteudo.tipo === "andamento" || m.conteudo.tipo === "link" || m.conteudo.tipo === "guia" || m.conteudo.tipo === "conferencia";
    return (
      <div data-mensagem={m.id} style={{ width: "100%", minWidth: 0 }}>
      <ConteudoDaConversa
        conteudo={m.conteudo}
        travado={!ativo && !ehAndamento && m.conteudo.tipo !== "mensagem"}
        ocupado={ocupado && ativo}
        escolhido={escolhidos[m.id] ?? null}
        focar={ativo && chat === "aberto"}
        acoes={{
          escolherSistema: (id) => conversa.tocar(m.id, { tipo: "sistema", id }),
          responder: (valor) => conversa.tocar(m.id, { tipo: "opcao", valor }),
          enviarArquivo: (arquivo) => conversa.tocar(m.id, { tipo: "arquivo", arquivo }),
          mudarGanhos: ativo ? conversa.mudarGanhos : undefined,
          confirmarGanhos: ativo ? (escolha) => conversa.tocar(m.id, { tipo: "ganhos", escolha }) : undefined,
          guia: ativo ? (acao) => conversa.tocar(m.id, { tipo: "guia", acao }) : undefined,
          tentarDeNovo: () => conversa.tocar(m.id, { tipo: "acao_erro" }),
          pedirAjuda: () => conversa.setAjudaAberta(true),
        }}
      />
      </div>
    );
  };

  return (
    <section className={s.pagina} data-identidade="via" data-leitura="ampla" data-testid="conexao" aria-labelledby="conexao-titulo">
      <h1 id="conexao-titulo" className={s.sr}>Conectar o sistema da empresa</h1>
      {/* O guia em vídeo do sistema (Bling, Omie, Tiny), durante o acesso: abre só quando ele pede ("Ver em vídeo"), sem botão no canto. */}
      <GuiaEmVideo guia={conversa.temVideo ? guiaDoSistema(conversa.jornada.sistema?.id) : null} pedido={pedidoVideo} soComPedido />
      <div className={s.grade}>
        <PainelSaber
          oculto={chat !== "aberto"}
          feitos={feitos}
          total={3}
          ultimo={ultimoFeito ? `${ultimoFeito.rotulo} · ${ultimoFeito.valor}` : atual ? `${atual.rotulo} · Agora` : "Ainda não aprendi nada"}
          itens={itens}
          testid="conexao-painel"
          idTitulo="conexao-saber-titulo"
        />

        <div id={ID_PAINEL_CHAT} className={s.painel} data-chat={chat} data-testid="conexao-chat" style={{ "--o": origem } as CSSProperties}>
          <CabecalhoConversa
            estado={estado}
            escrevendo={escrevendo}
            contador=""
            fim={pronta}
            avatarOculto={chat === "espera" || chat === "saiu"}
            extra={
              <FaixaDoPasso
                passo={passo}
                sistema={sistema}
                aberta={ajudaAberta}
                onAbrir={conversa.setAjudaAberta}
                onExplicar={conversa.explicarDeNovo}
                onSuporte={conversa.mostrarMensagemDoSuporte}
                mensagemParaAEquipe={mensagemParaAEquipe({ nome: props.nome, empresa: props.empresa, sistema, passo, erro: ultimoErro })}
                contato={contato}
                conectada={jaLigada}
                desligada={desligada}
                pronta={pronta && !jaLigada}
                onPassoAPasso={conversa.podePassoAPasso ? conversa.pedirPassoAPasso : undefined}
                onVideo={conversa.temVideo ? conversa.pedirVideo : undefined}
                onTrocar={conversa.podeTrocar ? trocar : undefined}
              />
            }
          />

          <div className={s.corpo}>
            <ListaDeMensagens
              mensagens={mensagens}
              carregando={carregando && chat === "aberto"}
              escrevendo={digitando}
              rotulo="Conversa para conectar o sistema"
              testidCarregando="conexao-carregando"
              renderConteudo={renderConteudo}
            />
            <div className={s.base}>
              <Compositor
                key={pergunta?.turnoId ?? "travado"}
                pergunta={pergunta}
                travadoComo={conversa.terminou && pronta ? "Conexão pronta" : aguardando ?? "A assistente está escrevendo…"}
                focar={focarCampo}
                ocupado={ocupado}
                onEnviar={enviarTexto}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
