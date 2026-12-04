import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowUp, Check, Copy, History, Maximize2, Minimize2, Plus, RotateCcw, Search, Square, Trash2, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useDitado } from "@/hooks/useDitado";
import { useOrganization } from "@/hooks/useSetup";
import { useSeuDia } from "@/hooks/useSeuDia";
import { BotaoDeDitado } from "@/components/ditado/BotaoDeDitado";
import { useTour } from "@/components/casca/tour/TourProvider";
import { Botao } from "@/components/via/Botao";
import { BotaoIcone } from "@/components/via/BotaoIcone";
import { Giro } from "@/components/via/Giro";
import { cx } from "@/components/via/cx";
import { movimentoReduzido, useVooSimbolo } from "@/components/via/simbolo";
// O rosto direto do arquivo: o índice da conversa traria a folha dela para o pacote principal.
import { AvatarAssistente } from "@/components/conversa/AvatarAssistente";
import { useAssistente, type MensagemAssistente } from "@/components/assistente/AssistenteContext";
import { RespostaMarkdown } from "@/components/assistente/RespostaMarkdown";
import { BotaoDoCanto, ID_CANTO } from "@/components/assistente/BotaoDoCanto";
import { ConviteDoCanto, rotaDaCasca, type SeuDiaDoCanto, type TipoDoBalao } from "@/components/assistente/ConviteDoCanto";
import { BoasVindas } from "@/components/assistente/BoasVindas";
import { PropostaCard } from "@/components/assistente/PropostaCard";
import { FatoSugeridoCard } from "@/components/assistente/FatoSugeridoCard";
import { SecaoSeuDia } from "@/components/assistente/seuDia/SecaoSeuDia";
import { ATRIBUTO_DA_CAMADA } from "@/components/assistente/cursor/alvos";
import { useCelular } from "@/components/assistente/useMidia";
import { TEXTOS_DO_SHOW, type ShowEmCurso } from "@/lib/assistente/show";
import type { Passo } from "@/lib/assistente/roteiro";
import { copiarTexto, htmlDaResposta } from "@/lib/assistente/copiar";
import { conversaComoTexto, paraTextoSimples } from "@/lib/assistente/texto";
import { PEDIDO_DO_CONVITE } from "@/lib/assistente/convite";
import {
  MARCA_VAZIA, aoAbrirSozinho, aoConviteNoDia, aoFechar, decidirAbertura, desligarAbertura, gravarMarca, lerMarca,
  religarAbertura, type MarcaDoDia,
} from "@/lib/assistente/aberturaDoDia";
import type { EstadoDoRascunho } from "@/lib/assistente/rascunho";
import { linhaPrincipal, rotuloDoNumero } from "@/lib/assistente/seuDia";
import { diaDeBrasilia } from "@/lib/painel";
import s from "./Assistente.module.css";

/** Sugestões por área da tela onde a pessoa está: começa pelo que faz sentido ali. */
const SUGESTOES_GERAIS = [
  "Como está meu funil hoje?",
  "Como estão as metas deste mês?",
  "Quais negócios estão parados há mais de 7 dias?",
  "Quais são minhas tarefas atrasadas?",
  "Quem está esperando resposta no WhatsApp?",
  "Quantos leads novos chegaram nos últimos 7 dias e de onde vieram?",
];
const SUGESTOES_POR_TELA: { prefixo: string; itens: string[] }[] = [
  { prefixo: "/deals", itens: ["Como está cada funil hoje?", "Quais os 5 maiores negócios abertos?", "Quais negócios estão parados há mais de 7 dias?", "Como crio um novo funil?"] },
  { prefixo: "/sales-goals", itens: ["Como estão as metas deste mês?", "Quem está mais longe da meta?", "Como crio uma meta de conversão por vendedor?"] },
  { prefixo: "/dashboard", itens: ["Resuma os números dos últimos 30 dias", "Qual origem traz mais leads?", "Como estão as metas deste mês?"] },
  { prefixo: "/contacts", itens: ["Quais leads chegaram esta semana?", "Resuma o que a IA sabe dos leads mais recentes", "Como importo contatos de outro CRM?"] },
  { prefixo: "/whatsapp", itens: ["Quem está esperando resposta?", "Quais conversas estão com SLA estourado?", "Passaram 24h, como respondo o cliente?", "Por que a IA não está respondendo?"] },
  { prefixo: "/agenda", itens: ["Quais reuniões tenho esta semana?", "Como a IA marca reuniões?"] },
  { prefixo: "/voz", itens: ["Como faço a primeira ligação pela IA?", "O que falta para ligar?"] },
  { prefixo: "/products", itens: ["Quais produtos estão com estoque baixo?", "Liste os produtos ativos e preços"] },
  { prefixo: "/settings", itens: ["O que ainda falta configurar?", "Quais automações estão ligadas?", "Como uso minha própria chave de IA?"] },
];
/** As sugestões da IA de atendimento: a tela de IA e a proposta são só de administrador. */
const SUGESTOES_DE_ADMIN_POR_TELA: { prefixo: string; itens: string[] }[] = [
  { prefixo: "/settings", itens: ["Otimize a IA para o meu negócio", "O que a IA não está sabendo responder?"] },
];

/**
 * Rotas sem a plataforma em volta: nem o botão do canto nem o painel aparecem.
 * A conversa "Conectar meu sistema" já é a assistente (com "Precisa de ajuda?"):
 * o botão do canto lá só cobriria o campo, no celular.
 */
function rotaSemAssistente(pathname: string): boolean {
  return (
    pathname.startsWith("/integracoes/conectar") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/f/") ||
    pathname === "/pending-approval" ||
    pathname === "/setup" ||
    pathname.startsWith("/setup/") ||
    pathname.startsWith("/conexao/")
  );
}

const chaveCantoVisto = (userId: string) => `via:canto-visto:${userId}`;

/** O dia de Brasília de agora: a marca do Seu dia conta dias do calendário de quem usa. */
const hojeEmBrasilia = () => diaDeBrasilia(new Date());

/** O dia de Brasília de uma data do banco, ou null com a data ausente ou ilegível. */
function diaOuNulo(instante: string | null | undefined): string | null {
  if (!instante) return null;
  try {
    return diaDeBrasilia(instante);
  } catch {
    return null;
  }
}

/** O foco não está em lugar nenhum (no corpo da página): devolvê-lo não tira a pessoa de onde ela está. */
function focoSolto(): boolean {
  const ativo = document.activeElement;
  return !ativo || ativo === document.body;
}

/** O atributo da camada da assistente: clique e tecla aqui dentro não pausam o show. */
const camada = { [ATRIBUTO_DA_CAMADA]: "" };

/** O limite do campo da pergunta; o `maxLength` não segura o texto posto pelo ditado (ele corta pelo `max`). */
const MAX_PERGUNTA = 2000;

/** Parado no Aplicar: no celular, a barra diz onde tocar (o painel cobriria o botão). */
// Os mesmos textos da legenda do cursor: uma frase só na tela.
const TOCAR_EM = { aplicar: TEXTOS_DO_SHOW.tocarParaAplicar, fato: TEXTOS_DO_SHOW.tocarEmSalvar } as const;

/** A frase principal do show, na barra e na faixa do painel. */
function textoDoShow(show: ShowEmCurso, celular: boolean): string {
  if (show.fase === "pausado") return TEXTOS_DO_SHOW.continuo;
  if (show.fase === "naMensagem") return TEXTOS_DO_SHOW.foiIsto;
  if (show.fase === "noAplicar") {
    if (celular) return show.roteiro.caminho === "fato" ? TOCAR_EM.fato : TOCAR_EM.aplicar;
    // No computador, a legenda do cursor ("É só clicar para aplicar").
    return show.legenda ?? (show.roteiro.caminho === "fato" ? TEXTOS_DO_SHOW.cliqueParaSalvar : TEXTOS_DO_SHOW.cliqueParaAplicar);
  }
  return TEXTOS_DO_SHOW.barra;
}

/**
 * A legenda do passo, quando ela diz algo além da frase principal. No Aplicar
 * e no "Foi isto?", a frase principal já é a legenda (dita do jeito da barra).
 */
function legendaDoShow(show: ShowEmCurso, principal: string): string | null {
  if (!show.legenda || show.fase === "noAplicar" || show.fase === "naMensagem") return null;
  return show.legenda === principal ? null : show.legenda;
}

/** O que o leitor de tela ouve do show (a frase, a legenda e o aviso), ou vazio sem show. */
function falaDoShow(show: ShowEmCurso | null, celular: boolean): string {
  if (!show) return "";
  const principal = textoDoShow(show, celular);
  return [principal, legendaDoShow(show, principal), show.aviso].filter(Boolean).join(". ");
}

/** O passo do Aplicar já passou: a proposta foi aplicada (descartada, o show teria parado). */
function depoisDoAplicar(show: ShowEmCurso): boolean {
  // O irParaTela (abrir a tela pedida) não tem Aplicar: a lista vale como a dos passos em geral.
  const i = (show.roteiro.passos as readonly Passo[]).findIndex((p) => p.tipo === "pararNoAplicar");
  return i >= 0 && show.passo > i;
}

/**
 * O show aparece no painel (com a faixa) em vez da barra? No "Foi isto?", só
 * quando a pessoa pediu ("Não", para explicar). No computador, também parado
 * no Aplicar (o "pode" vale pelo painel) e depois de aplicada (o clique na aba
 * Versões acontece com o painel aberto). No celular, o painel cobre a tela: o
 * resto é barra.
 */
function showNoPainel(show: ShowEmCurso, celular: boolean, painelPedido: boolean): boolean {
  if (show.fase === "naMensagem") return painelPedido;
  if (celular) return false;
  return show.fase === "noAplicar" || depoisDoAplicar(show);
}

/**
 * A barra que substitui o painel durante o show: o que a assistente está
 * fazendo, a legenda do passo, o aviso da recusa e "Parar" (com "Continuar"
 * depois de uma pausa, e "Sim" e "Não" no "Foi isto?"). O leitor de tela ouve
 * tudo pela região falada do painel, sempre montada.
 */
function BarraDoShow({ show, celular, enviando, pararRef, aoParar, aoContinuar, aoSim, aoNao }: {
  show: ShowEmCurso; celular: boolean; enviando: boolean; pararRef: RefObject<HTMLButtonElement>;
  aoParar: (motivo: "pessoa" | "esc") => void; aoContinuar: () => void; aoSim: () => void; aoNao: () => void;
}) {
  const principal = textoDoShow(show, celular);
  const legenda = legendaDoShow(show, principal);
  return (
    <div
      className={s.barra}
      role="region"
      aria-label="A assistente na tela"
      data-testid="assistente-barra"
      data-identidade="via"
      {...camada}
      onKeyDown={(ev) => { if (ev.key === "Escape") { ev.preventDefault(); aoParar("esc"); } }}
    >
      <AvatarAssistente tamanho={28} testId="assistente-barra-rosto" className={s.rostoNoBranco} />
      <div className={s.barraTexto} data-testid="assistente-barra-texto">
        <span>{principal}</span>
        {legenda ? <span className={s.barraLegenda} data-testid="assistente-barra-legenda">{legenda}</span> : null}
        {show.aviso ? <span className={s.barraAviso} data-testid="assistente-barra-aviso">{show.aviso}</span> : null}
      </div>
      {show.fase === "naMensagem" ? (
        <>
          <button type="button" className={s.barraBotao} onClick={aoSim} disabled={enviando} data-testid="assistente-barra-sim">Sim</button>
          <button type="button" className={s.barraBotao} onClick={aoNao} data-testid="assistente-barra-nao">Não</button>
        </>
      ) : null}
      {show.fase === "pausado" ? (
        <button type="button" className={s.barraBotao} onClick={aoContinuar} data-testid="assistente-barra-continuar">
          {TEXTOS_DO_SHOW.continuar}
        </button>
      ) : null}
      <button ref={pararRef} type="button" className={cx(s.barraBotao, s.barraParar)} onClick={() => aoParar("pessoa")} data-testid="assistente-barra-parar">
        <Square size={12} strokeWidth={2.25} aria-hidden="true" />
        {TEXTOS_DO_SHOW.parar}
      </button>
    </div>
  );
}

function lerCantoVisto(userId: string | null): boolean {
  if (!userId) return true;
  try {
    return window.localStorage.getItem(chaveCantoVisto(userId)) === "1";
  } catch {
    return true;
  }
}

function gravarCantoVisto(userId: string | null) {
  if (!userId) return;
  try {
    window.localStorage.setItem(chaveCantoVisto(userId), "1");
  } catch {
    /* navegador sem armazenamento: o ponto pode voltar, e tudo bem */
  }
}

export type FasePainel = "fechado" | "abrindo" | "aberto" | "fechando";
const ABRE_MS = 520;
const FECHA_MS = 360;

const quando = (ms: number) => {
  const d = new Date(ms);
  const hoje = new Date();
  return d.toDateString() === hoje.toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Botão pequeno que mostra "Copiado" por um instante depois de copiar. */
function BotaoCopiar({ rotulo, copiar, testId }: { rotulo: string; copiar: () => Promise<boolean>; testId: string }) {
  const [feito, setFeito] = useState(false);
  useEffect(() => {
    if (!feito) return;
    const t = setTimeout(() => setFeito(false), 2000);
    return () => clearTimeout(t);
  }, [feito]);
  const aoClicar = async () => {
    if (await copiar()) setFeito(true);
    else toast.error("Não deu para copiar. Selecione o texto e use Ctrl+C.");
  };
  return (
    <button type="button" onClick={() => void aoClicar()} className={s.copiar} data-testid={testId}>
      {feito ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
      {feito ? "Copiado" : rotulo}
    </button>
  );
}

function Autor() {
  return (
    <p className={s.autor}>
      <AvatarAssistente tamanho={20} testId="assistente-autor-rosto" className={s.rostoNoBranco} />
      <span>Assistente</span>
    </p>
  );
}

function Resposta({ m, novoTurno, ultima, onNavegar, onAbrirFato, onTentarDeNovo }: {
  m: MensagemAssistente; novoTurno: boolean; ultima: boolean; onNavegar: () => void; onAbrirFato: () => void; onTentarDeNovo: () => void;
}) {
  const corpo = useRef<HTMLDivElement>(null);
  const { vistaDaProposta } = useAssistente();
  return (
    <div className={cx(s.msg, s.dela, novoTurno && s.turno)} data-testid="assistente-resposta">
      {novoTurno ? <Autor /> : null}
      {m.erro ? (
        <div className={s.erro}>
          <p className={s.erroTexto}>
            <span className={s.sr}>Assistente: </span>
            {m.texto}
          </p>
          {ultima ? (
            <Botao variante="contorno" tamanho="compacto" icone={<RotateCcw size={16} strokeWidth={1.75} />} onClick={onTentarDeNovo} data-testid="assistente-tentar-de-novo">
              Tentar de novo
            </Botao>
          ) : null}
        </div>
      ) : (
        <>
          <div className={s.texto} ref={corpo}>
            <span className={s.sr}>Assistente: </span>
            <RespostaMarkdown texto={m.texto} onNavegar={onNavegar} />
          </div>
          {m.proposta ? <PropostaCard id={m.proposta.id} onNavegar={onNavegar} vistaEm={vistaDaProposta(m.proposta.id)} /> : null}
          {m.fato ? <FatoSugeridoCard fato={m.fato} onNavegar={onAbrirFato} /> : null}
          <BotaoCopiar
            rotulo="Copiar" testId="assistente-copiar"
            copiar={() => copiarTexto(paraTextoSimples(m.texto, window.location.origin), corpo.current ? htmlDaResposta(corpo.current) : undefined)}
          />
        </>
      )}
    </div>
  );
}

/**
 * A assistente do CRM: o botão do canto (o rosto dela) e o painel que nasce dele.
 * Montado uma vez acima das rotas: o painel não fecha nem perde a conversa quando
 * a pessoa clica num link da resposta.
 */
export function AssistentePainel() {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const { isApproved, isAdmin, user, profile } = useAuth();
  const tour = useTour();
  const voo = useVooSimbolo();
  const a = useAssistente();
  const userId = user?.id ?? null;
  const celular = useCelular();
  // O Seu dia: o número do botão em toda carga; a meta e a equipe só com o painel aberto.
  const { seuDia, carregando: carregandoDia, erro: erroDoDia } = useSeuDia({ painelAberto: a.aberto });
  const { data: org } = useOrganization();
  // O show do cursor: os da IA são só do administrador; o irParaTela (abrir a tela
  // pedida) roda também para o membro. Com ele andando, o painel vira a barra
  // (showNoPainel diz quando o painel fica). Com o painel fechado, é sempre a
  // barra: a pessoa nunca fica sem o "Parar".
  const show = a.show ?? null;
  // O "Não" do "Foi isto?": o painel abre neste show, sem pará-lo, para a pessoa explicar.
  const [painelPedidoEm, setPainelPedidoEm] = useState<string | null>(null);
  const emBarra = !!show && (!a.aberto || !showNoPainel(show, celular, painelPedidoEm === show.id));
  const pararShow = useCallback((motivo: "pessoa" | "esc" = "pessoa") => a.controleDoShow?.parar(motivo), [a.controleDoShow]);
  const pararNaBarra = useRef<HTMLButtonElement>(null);
  const emBarraRef = useRef(emBarra);
  emBarraRef.current = emBarra;
  // O painel e a barra do commit anterior (o efeito do show os atualiza): diz se o
  // painel fecha vindo da barra, sem nada à vista para animar.
  // No começo, o painel está à vista se abriu aberto e sem a barra (a fase nasce do `aberto`).
  const antesDoShow = useRef({ emBarra, painelVisivel: a.aberto && !emBarra });

  const [fase, setFase] = useState<FasePainel>(a.aberto ? "aberto" : "fechado");
  const [telaCheia, setTelaCheia] = useState(false);
  const [texto, setTexto] = useState("");
  const [grande, setGrande] = useState(false);
  const [historico, setHistorico] = useState(false);
  const [busca, setBusca] = useState("");
  const [confirmarApagar, setConfirmarApagar] = useState<string | null>(null);
  const [cantoVisto, setCantoVisto] = useState(() => lerCantoVisto(userId));
  const fim = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const rolo = useRef<HTMLDivElement>(null);
  const canto = useRef<HTMLButtonElement>(null);
  const faseAnterior = useRef<FasePainel>(fase);
  const idPessoa = useRef(userId);
  idPessoa.current = userId;
  // Aberto sozinho: o painel não tira o foco de onde a pessoa já está. Ele só abre sozinho
  // com o foco solto, mas ela pode ter ido a um campo entre a decisão e a abertura.
  const semRoubarFoco = useRef(false);

  useEffect(() => setCantoVisto(lerCantoVisto(userId)), [userId]);

  // ---------- o Seu dia: a marca da abertura (neste aparelho, por pessoa) ----------
  // A tela guarda a marca também: sem o navegador gravar, ela vale até recarregar.
  const [memoriaDaMarca, setMemoriaDaMarca] = useState<{ quem: string | null; marca: MarcaDoDia }>(() => ({
    quem: userId,
    marca: userId ? lerMarca(userId) : MARCA_VAZIA,
  }));
  if (memoriaDaMarca.quem !== userId) setMemoriaDaMarca({ quem: userId, marca: userId ? lerMarca(userId) : MARCA_VAZIA });
  const marca = memoriaDaMarca.quem === userId ? memoriaDaMarca.marca : MARCA_VAZIA;
  const marcaRef = useRef(marca);
  marcaRef.current = marca;
  const mudarMarca = useCallback((f: (m: MarcaDoDia) => MarcaDoDia) => {
    const quem = idPessoa.current;
    if (!quem) return;
    const nova = f(marcaRef.current);
    marcaRef.current = nova;
    setMemoriaDaMarca({ quem, marca: nova });
    gravarMarca(quem, nova);
  }, []);
  // Outra aba mudou a marca ("Não abrir sozinho", um fechar): esta relê, para não gravar por cima.
  useEffect(() => {
    if (!userId) return;
    const aoMudar = () => {
      const lida = lerMarca(userId);
      const atual = marcaRef.current;
      if (lida.ultimoDia === atual.ultimoDia && lida.diasSemUso === atual.diasSemUso && lida.desligado === atual.desligado) return;
      marcaRef.current = lida;
      setMemoriaDaMarca({ quem: userId, marca: lida });
    };
    window.addEventListener("storage", aoMudar);
    return () => window.removeEventListener("storage", aoMudar);
  }, [userId]);

  // ---------- o Seu dia: a abertura automática, uma decisão por carga da página ----------
  // A primeira tela desta carga: o link direto é dela, não da tela de agora.
  const inicio = useRef({ rota: pathname, busca: search });
  // O balão que o ConviteDoCanto decidiu (ou nenhum): vale a primeira resposta da carga.
  const [conviteDecidido, setConviteDecidido] = useState<{ tipo: TipoDoBalao | null } | null>(null);
  const aoDecidirConvite = useCallback((tipo: TipoDoBalao | null) => {
    setConviteDecidido((antes) => antes ?? { tipo });
  }, []);
  const decidiu = useRef(false);
  // A pessoa abriu o painel antes da decisão: ela já está nele, e ele não abre sozinho por cima.
  const abriuAntes = useRef(false);
  // Com erro no resumo, o Seu dia não abre nesta carga, nem depois, se a leitura voltar.
  const deuErro = useRef(false);
  // O balão do Seu dia (na tela estreita, ou com a pessoa já mexendo na tela), até ela
  // abrir o painel ou dispensá-lo.
  const [balao, setBalao] = useState(false);
  // A pessoa já tocou, clicou ou teclou nesta carga. Conta só depois do login e da
  // aprovação: o que ela fez na tela de entrar não diz que está ocupada aqui. Em captura,
  // para valer também o que um menu ou um diálogo não deixa subir. O primeiro basta.
  const mexeu = useRef(false);
  useEffect(() => {
    if (!userId || !isApproved || mexeu.current) return;
    function marcar() {
      mexeu.current = true;
      tirar();
    }
    function tirar() {
      document.removeEventListener("pointerdown", marcar, true);
      document.removeEventListener("keydown", marcar, true);
    }
    document.addEventListener("pointerdown", marcar, true);
    document.addEventListener("keydown", marcar, true);
    return tirar;
  }, [userId, isApproved]);
  // A abertura de agora é automática (sozinho ou pelo "Ver meu dia")? E a pessoa já usou?
  const automatica = useRef(false);
  const usou = useRef(false);
  // "Usar" é clicar numa linha ou ação do Seu dia ou mandar mensagem no painel.
  const marcarUso = useCallback(() => {
    usou.current = true;
  }, []);

  const { abrir: abrirOPainel, novaConversa } = a;
  /** Abre na tela inicial, como o "Nova conversa": a conversa anterior continua no histórico. */
  const abrirNoSeuDia = useCallback((sozinho: boolean) => {
    automatica.current = true;
    usou.current = false;
    semRoubarFoco.current = sozinho;
    setHistorico(false);
    novaConversa();
    abrirOPainel();
  }, [abrirOPainel, novaConversa]);

  // Abriu ou fechou. Aberto por qualquer caminho, o balão do Seu dia sai. Ao fechar, a
  // marca conta o uso: só a abertura automática soma um dia sem uso; a que a pessoa
  // pediu (o botão, a Central de ajuda) conta como usada. Vem antes da decisão: no mesmo
  // commit, a pessoa que acabou de abrir já conta.
  const abertoAntes = useRef(a.aberto);
  useEffect(() => {
    const antes = abertoAntes.current;
    abertoAntes.current = a.aberto;
    if (a.aberto) {
      if (!decidiu.current) abriuAntes.current = true;
      setBalao(false);
      return;
    }
    if (!antes) return;
    mudarMarca((m) => aoFechar(m, hojeEmBrasilia(), automatica.current ? usou.current : true));
    automatica.current = false;
    usou.current = false;
    semRoubarFoco.current = false;
  }, [a.aberto, mudarMarca]);

  const reunioesHoje = seuDia?.linhas.find((l) => l.tipo === "reunioes")?.itens.length ?? 0;
  // A assistente é uma só na tela: com o símbolo em voo (a volta da conexão), ela não abre
  // por cima. A chegada do onboarding já cai no dia do onboarding.
  const ocupada = voo.ativo;
  useEffect(() => {
    if (decidiu.current || !userId) return;
    if (erroDoDia) deuErro.current = true;
    // A decisão espera o convite: o convite decidido para a tela gasta o dia, com ou sem resumo.
    if (!conviteDecidido) return;
    const hoje = hojeEmBrasilia();
    const conviteNaTela = conviteDecidido.tipo !== null && conviteDecidido.tipo !== "seu_dia";
    if (deuErro.current) {
      decidiu.current = true;
      if (conviteNaTela) mudarMarca((m) => aoConviteNoDia(m, hoje));
      return;
    }
    if (carregandoDia || !seuDia || org === undefined) return;
    // A raiz só leva à tela inicial da empresa: a decisão espera a tela de verdade.
    if (pathname === "/") return;
    decidiu.current = true;
    const { modo } = decidirAbertura({
      hoje,
      largura: window.innerWidth,
      rotaInicial: inicio.current.rota,
      buscaInicial: inicio.current.busca,
      // Onboarding pela metade: o "Continuar configuração" fica na frente, como no dia do onboarding.
      diaDoOnboarding: org?.setup_completed === true ? diaOuNulo(org.setup_completed_at) : hoje,
      tourAtivo: tour.ativo,
      tourVisto: tour.visto,
      conviteNaTela,
      naCasca: rotaDaCasca(pathname) && !rotaSemAssistente(pathname),
      pendentes: seuDia.pendentes,
      reunioesHoje,
      marca: marcaRef.current,
    });
    // Um balão por dia: o convite decidido para a tela gasta o dia do Seu dia.
    if (conviteNaTela) mudarMarca((m) => aoConviteNoDia(m, hoje));
    // Quem já abriu o painel (pelo botão, a Central de ajuda, o convite) está nele: nada abre por cima.
    if (modo === "nada" || ocupada || abriuAntes.current) return;
    // Com a pessoa já mexendo na tela (o foco num campo, num link, num item ou num diálogo,
    // ou um toque ou uma tecla desde a entrada), o painel não cai por cima do que ela faz:
    // vem o balão, como no celular. O dia conta quando ele entra na tela.
    if (modo === "balao" || mexeu.current || !focoSolto()) {
      setBalao(true);
      return;
    }
    mudarMarca((m) => aoAbrirSozinho(m, hoje));
    abrirNoSeuDia(true);
  }, [
    userId, carregandoDia, erroDoDia, seuDia, conviteDecidido, org, pathname, tour.ativo, tour.visto, reunioesHoje, ocupada,
    mudarMarca, abrirNoSeuDia,
  ]);

  // As fases seguem o `aberto` do contexto (o botão do canto, a Central de ajuda e o
  // fechar mexem só nele): abrindo (0,52 s) → aberto; fechando (0,36 s) → fechado.
  useEffect(() => {
    let t: number | undefined;
    if (a.aberto && (fase === "fechado" || fase === "fechando")) {
      setTelaCheia(typeof window.matchMedia === "function" && window.matchMedia("(max-width: 899px)").matches);
      setCantoVisto(true);
      gravarCantoVisto(idPessoa.current);
      if (movimentoReduzido()) setFase("aberto");
      else {
        setFase("abrindo");
        t = window.setTimeout(() => setFase("aberto"), ABRE_MS);
      }
    } else if (!a.aberto && (fase === "abrindo" || fase === "aberto")) {
      // Fechou com o painel na barra (o fim do irParaTela no celular): não há o que
      // animar, e o painel não pode voltar nem por um instante.
      if (movimentoReduzido() || !antesDoShow.current.painelVisivel) setFase("fechado");
      else {
        setFase("fechando");
        t = window.setTimeout(() => setFase("fechado"), FECHA_MS);
      }
    }
    return () => window.clearTimeout(t);
    // `fase` de fora: só o `aberto` dispara a troca; os timers levam ao fim.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.aberto]);

  // Foco: ao abrir vai ao campo; ao fechar volta ao botão do canto.
  useEffect(() => {
    const antes = faseAnterior.current;
    faseAnterior.current = fase;
    if ((fase === "abrindo" || fase === "aberto") && antes === "fechado") {
      // Aberto sozinho, o painel só leva o foco que estava solto: quem já está num campo fica lá.
      if (!semRoubarFoco.current || focoSolto()) campo.current?.focus({ preventScroll: true });
    } else if (fase === "fechado" && antes !== "fechado" && !emBarraRef.current) {
      // Com o show, o canto não aparece: o foco já foi para o "Parar" da barra.
      // Só volta ao canto o foco que estava no painel: com ele fora da tela, esse foco caiu
      // no corpo da página. Depois do rascunho, o foco já está no campo da conversa e fica lá.
      if (focoSolto()) (canto.current ?? document.getElementById(ID_CANTO))?.focus({ preventScroll: true });
    }
  }, [fase]);

  // O painel sai para a barra: o foco vai para o "Parar" (senão cairia no corpo da
  // página). A barra sai e o painel volta: o foco volta para o compositor.
  // Sem o `aberto`, só fica à vista o painel que já estava (a animação de fechar): o
  // que estava na barra não volta a montar (antesDoShow guarda o commit anterior).
  const painelVisivel = fase !== "fechado" && !emBarra && (a.aberto || antesDoShow.current.painelVisivel);

  // Responder falando: o texto ditado entra no campo e a pessoa envia. No limite, o ditado
  // corta sem partir palavra e para sozinho.
  const ditado = useDitado({ valor: texto, aoMudar: setTexto, max: MAX_PERGUNTA });
  const idAvisoDoDitado = useId();
  const { parar: pararDitado } = ditado;
  // O painel saiu da tela (fechou, virou a barra do show): o microfone não fica ouvindo escondido.
  // No fechar, já no clique, sem esperar a animação.
  useEffect(() => {
    if (!painelVisivel || !a.aberto) pararDitado();
  }, [painelVisivel, a.aberto, pararDitado]);
  useEffect(() => {
    const antes = antesDoShow.current;
    antesDoShow.current = { emBarra, painelVisivel };
    if (emBarra && !antes.emBarra && antes.painelVisivel) pararNaBarra.current?.focus({ preventScroll: true });
    // Só com o painel aberto: no fim do irParaTela no celular, o teclado não abre à toa.
    else if (!emBarra && antes.emBarra && painelVisivel && a.aberto) campo.current?.focus({ preventScroll: true });
  }, [emBarra, painelVisivel, a.aberto]);

  useEffect(() => {
    fim.current?.scrollIntoView({ behavior: movimentoReduzido() ? "auto" : "smooth", block: "end" });
  }, [a.conversa?.mensagens.length, a.enviando]);

  // O tour começou ("Ver o tour de novo") com o painel aberto: o painel fecha, e o
  // guia e o balão não passam por cima dele.
  const fecharRef = useRef(a.fechar);
  fecharRef.current = a.fechar;
  const abertoRef = useRef(a.aberto);
  abertoRef.current = a.aberto;
  useEffect(() => {
    if (tour.ativo && abertoRef.current) fecharRef.current();
  }, [tour.ativo]);

  const abrir = useCallback(() => a.abrir(), [a]);

  // O "Foi isto?" fica na barra (o painel esconderia a bolha marcada): "Sim" responde
  // por ela; "Não" abre o painel sem parar o show, para a pessoa explicar.
  const responderSim = () => { marcarUso(); a.abrir(); void a.enviar("sim"); };
  const explicar = () => { if (show) setPainelPedidoEm(show.id); a.abrir(); };

  if (rotaSemAssistente(pathname) || !isApproved) return null;

  const visivel = painelVisivel;
  // A assistente é uma só na tela: com o símbolo em voo (a chegada do onboarding, a volta
  // da conexão) ou com a chegada ainda por começar (o state some no mesmo render em que o
  // tour entra), o botão do canto espera; o guia do tour ocupa o canto e o devolve ao terminar.
  const chegando = (state as { chegada?: boolean } | null)?.chegada === true;
  const mostrarCanto = !visivel && !show && !tour.ativo && !voo.ativo && !chegando;
  // Enquanto o Seu dia carrega, nem o ponto: ele entraria e logo daria lugar ao número.
  const novidade = !!userId && tour.visto && !tour.ativo && !cantoVisto && !carregandoDia;
  // O número do Seu dia no botão. Com erro, nenhum: um número velho diria o que não é mais.
  const numero = erroDoDia ? null : rotuloDoNumero(seuDia?.pendentes ?? 0);
  const sugestoes = [
    ...(SUGESTOES_POR_TELA.find((x) => pathname.startsWith(x.prefixo))?.itens ?? SUGESTOES_GERAIS),
    ...(isAdmin ? SUGESTOES_DE_ADMIN_POR_TELA.find((x) => pathname.startsWith(x.prefixo))?.itens ?? [] : []),
  ];
  // Durante uma resposta, Enter não envia nem apaga o que a pessoa já digitou.
  const mandar = () => { if (a.enviando || !texto.trim()) return; const t = texto; setTexto(""); marcarUso(); void a.enviar(t); };
  // O botão escolhido some com a resposta, e o foco cairia no corpo da página. No computador,
  // volta ao campo, pronto para a próxima pergunta; no celular, vai para a conversa, para o
  // teclado não abrir por cima da resposta.
  const escolher = (pergunta: string) => {
    marcarUso();
    void a.enviar(pergunta);
    (celular ? rolo.current : campo.current)?.focus({ preventScroll: true });
  };
  // O Seu dia navega como o link da resposta (no celular, o painel fecha). O rascunho e o
  // "Responder" fecham em qualquer largura: o painel cobriria o campo da conversa.
  const navegarDoSeuDia = (rota: string, opcoes?: { fecharPainel?: boolean; state?: EstadoDoRascunho }) => {
    // O rascunho vai no state, nunca na URL.
    navigate(rota, opcoes?.state ? { state: opcoes.state } : undefined);
    setGrande(false);
    if (opcoes?.fecharPainel || telaCheia) a.fechar();
  };
  // "Não abrir sozinho" e "Abrir sozinho todo dia". Religado, ele não abre de novo hoje.
  const alternarAbertura = () => {
    mudarMarca((m) => (m.desligado ? aoAbrirSozinho(religarAbertura(m), hojeEmBrasilia()) : desligarAbertura(m)));
  };
  // O balão do Seu dia, quando a abertura o pediu: "Ver meu dia" é abertura automática
  // (sem uso ainda); "Agora não" e Esc contam como fechar sem usar.
  const textoDoBalao = balao && seuDia && !erroDoDia ? linhaPrincipal(seuDia) : null;
  const balaoDoSeuDia: SeuDiaDoCanto | null = textoDoBalao ? {
    texto: textoDoBalao,
    aoAbrir: () => abrirNoSeuDia(false),
    aoDispensar: () => {
      setBalao(false);
      mudarMarca((m) => aoFechar(m, hojeEmBrasilia(), false));
    },
    // O dia conta quando o balão entra na tela.
    aoMostrar: () => mudarMarca((m) => aoAbrirSozinho(m, hojeEmBrasilia())),
  } : null;
  // Sem saber se a pessoa já conversou (leitura falhou), ela não é tratada como nova.
  const nuncaConversou = a.conversas.length === 0 && !a.conversasFalharam;
  const alvo = semAcento(busca.trim());
  const encontradas = alvo
    ? a.conversas.filter((c) => semAcento(c.titulo).includes(alvo) || c.mensagens.some((m) => semAcento(m.texto).includes(alvo)))
    : a.conversas;
  const primeiroNome = (profile?.full_name ?? "").trim().split(/\s+/)[0] ?? "";

  const tecla = (ev: KeyboardEvent<HTMLElement>) => {
    if (ev.key === "Escape" && !ev.defaultPrevented) {
      ev.preventDefault();
      // Durante o show, Esc encerra o show (o campo volta ao que estava salvo), não o painel.
      if (show) a.controleDoShow?.parar("esc");
      else a.fechar();
      return;
    }
    if (ev.key !== "Tab" || !telaCheia) return;
    const painel = ev.currentTarget;
    const focaveis = Array.from(painel.querySelectorAll<HTMLElement>("button, [href], input, textarea, [tabindex='0']")).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0,
    );
    if (!focaveis.length) return;
    const primeiro = focaveis[0];
    const ultimo = focaveis[focaveis.length - 1];
    if (ev.shiftKey && (document.activeElement === primeiro || document.activeElement === painel)) {
      ev.preventDefault();
      ultimo.focus();
    } else if (!ev.shiftKey && document.activeElement === ultimo) {
      ev.preventDefault();
      primeiro.focus();
    }
  };

  const mensagens = a.conversa?.mensagens ?? [];
  const ultimaDe = mensagens.length ? mensagens[mensagens.length - 1].papel : null;

  return (
    <>
      <BotaoDoCanto ref={canto} mostrar={mostrarCanto} novidade={novidade} numero={numero} onAbrir={abrir} />
      {/* Os balões do canto, só depois do tour: os convites de admin (o do assistente no primeiro dia e os
          do sistema da empresa) e, por último, o do Seu dia. Abrir o painel já marca o canto visto (o
          efeito do `aberto`): o convite do assistente não volta. */}
      <ConviteDoCanto
        mostrar={mostrarCanto && tour.visto}
        admin={!!isAdmin}
        seuDia={balaoDoSeuDia}
        aoDecidir={aoDecidirConvite}
        assistente={userId ? {
          userId,
          cantoVisto,
          // Leitura que falhou não prova que a pessoa nunca conversou: sem convite.
          jaConversou: a.conversas.length > 0 || a.conversasFalharam,
          carregando: a.carregando,
          enviando: a.enviando,
          aceitar: () => a.abrir(PEDIDO_DO_CONVITE),
        } : undefined}
      />
      {/* Sempre montada: o leitor de tela só lê o que muda numa região que já existia. */}
      <div className={s.sr} aria-live="polite" data-testid="assistente-show-falado">{falaDoShow(show, celular)}</div>
      {emBarra && show ? (
        <BarraDoShow
          show={show} celular={celular} enviando={a.enviando} pararRef={pararNaBarra} aoParar={pararShow}
          aoContinuar={() => a.controleDoShow?.continuar()} aoSim={responderSim} aoNao={explicar}
        />
      ) : null}

      {visivel ? (
        <section
          role="dialog"
          aria-modal={telaCheia || undefined}
          aria-labelledby="assistente-titulo"
          data-testid="assistente-painel"
          data-identidade="via"
          data-fase={fase}
          {...camada}
          tabIndex={-1}
          className={cx(s.painel, grande && s.grande, fase === "abrindo" && s.abrindo, fase === "fechando" && s.fechando)}
          onKeyDown={tecla}
        >
          <div className={s.dentro}>
            <header className={s.cab}>
              {/* O anel do onboarding acende enquanto ela responde. */}
              <AvatarAssistente tamanho={40} pensando={a.enviando} testId="assistente-rosto" />
              <div className={s.cabTexto}>
                <h2 id="assistente-titulo">Sua assistente</h2>
                <p>{a.enviando ? "digitando…" : "Online"}</p>
              </div>
              <div className={s.cabAcoes}>
                <BotaoIcone
                  rotulo="Nova conversa" variante="discreto" className={s.acaoCab} alinharDica="fim"
                  icone={<Plus size={20} strokeWidth={1.75} />}
                  onClick={() => { a.novaConversa(); setHistorico(false); campo.current?.focus(); }}
                  data-testid="assistente-nova"
                />
                <BotaoIcone
                  rotulo="Conversas anteriores" variante="discreto" className={s.acaoCab} alinharDica="fim"
                  pressionado={historico}
                  icone={<History size={20} strokeWidth={1.75} />}
                  onClick={() => setHistorico((h) => !h)}
                  data-testid="assistente-historico"
                />
                {telaCheia ? null : (
                  <BotaoIcone
                    rotulo={grande ? "Diminuir" : "Expandir"} variante="discreto" className={s.acaoCab} alinharDica="fim"
                    icone={grande ? <Minimize2 size={20} strokeWidth={1.75} /> : <Maximize2 size={20} strokeWidth={1.75} />}
                    onClick={() => setGrande((g) => !g)}
                    data-testid="assistente-expandir"
                  />
                )}
                <BotaoIcone
                  rotulo="Fechar a assistente" variante="discreto" className={s.acaoCab} alinharDica="fim"
                  icone={<X size={20} strokeWidth={1.75} />}
                  onClick={a.fechar}
                  data-testid="assistente-fechar"
                />
              </div>
            </header>

            {show ? (
              // O show segue com o painel aberto (o Aplicar no computador, depois de aplicada,
              // ou o "Não" do "Foi isto?"): a frase, o aviso e o "Parar". A fala vai pela região falada.
              <div className={s.faixaDoShow} data-testid="assistente-faixa-show">
                <p className={s.faixaTexto}>
                  <span>{show.fase === "andando" || show.fase === "esperando" ? show.legenda ?? TEXTOS_DO_SHOW.barra : textoDoShow(show, celular)}</span>
                  {show.aviso ? <span className={s.faixaAviso}>{show.aviso}</span> : null}
                </p>
                {show.fase === "pausado" ? (
                  <button type="button" className={s.barraBotao} onClick={() => a.controleDoShow?.continuar()} data-testid="assistente-faixa-continuar">
                    {TEXTOS_DO_SHOW.continuar}
                  </button>
                ) : null}
                <button type="button" className={cx(s.barraBotao, s.barraParar)} onClick={() => pararShow("pessoa")} data-testid="assistente-faixa-parar">
                  <Square size={12} strokeWidth={2.25} aria-hidden="true" />
                  {TEXTOS_DO_SHOW.parar}
                </button>
              </div>
            ) : null}

            <div ref={rolo} className={s.rolo} tabIndex={-1} data-testid="assistente-rolo">
              {historico ? (
                <div className={s.historico} data-testid="assistente-lista-historico">
                  <h3 className={s.historicoTitulo}>Conversas anteriores</h3>
                  <div className={s.busca}>
                    <Search size={18} strokeWidth={1.75} aria-hidden="true" />
                    <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nas conversas" aria-label="Buscar nas conversas" data-testid="assistente-busca" />
                  </div>
                  {a.carregando ? <p className={s.historicoAviso}><Giro tamanho={16} /> Carregando…</p> : null}
                  {!a.carregando && encontradas.length === 0 ? (
                    <p className={s.historicoAviso}>{alvo ? "Nenhuma conversa com esse termo." : "Nenhuma conversa ainda."}</p>
                  ) : null}
                  <ul className={s.historicoLista}>
                    {encontradas.map((c) => (
                      <li key={c.id} className={s.historicoItem} data-testid="assistente-item-historico">
                        <button type="button" className={s.historicoAbrir} onClick={() => { a.selecionar(c.id); setHistorico(false); setBusca(""); }}>
                          <span className={s.historicoNome}>{c.titulo}</span>
                          <span className={s.historicoQuando}>{quando(c.atualizada)}</span>
                        </button>
                        {confirmarApagar === c.id ? (
                          <button type="button" className={s.apagarConfirmar} onClick={() => { setConfirmarApagar(null); void a.apagar(c.id); }} aria-label={`Confirmar: apagar ${c.titulo}`} data-testid="assistente-apagar-confirmar">
                            Apagar?
                          </button>
                        ) : (
                          <button type="button" className={s.apagar} onClick={() => setConfirmarApagar(c.id)} aria-label={`Apagar ${c.titulo}`} title="Apagar">
                            <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : !a.conversa ? (
                // A tela inicial: o Seu dia no topo, no lugar da saudação, e logo abaixo as
                // sugestões (ou as boas-vindas). Com as conversas chegando, só a parte de baixo espera.
                <div className={s.inicio} data-testid="assistente-inicio">
                  <SecaoSeuDia
                    seuDia={seuDia}
                    carregando={carregandoDia}
                    erro={erroDoDia}
                    primeiroNome={primeiroNome || null}
                    desligado={marca.desligado}
                    aoUsar={marcarUso}
                    aoNavegar={navegarDoSeuDia}
                    aoPerguntar={escolher}
                    aoAlternarAbertura={alternarAbertura}
                  />
                  {a.carregando ? (
                    // Sem botões enquanto as conversas chegam: a troca para as boas-vindas não muda o botão debaixo do dedo.
                    <div className={s.boas} aria-busy="true" data-testid="assistente-carregando">
                      <span className={s.sr}>Carregando…</span>
                    </div>
                  ) : nuncaConversou ? (
                    // Quem nunca conversou vê o que a assistente faz, em ações, no lugar das perguntas genéricas.
                    <BoasVindas admin={!!isAdmin} desabilitado={a.enviando} aoEscolher={escolher} />
                  ) : (
                    <div className={s.boas} data-testid="assistente-sugestoes">
                      <p className={s.corpo}>Pergunte sobre contatos, negócios, funis, metas, conversas, agenda, equipe e números, ou sobre como usar a plataforma. Eu respondo com o link da tela, e dá para copiar e mandar para alguém.</p>
                      <div className={s.sugestoes} role="group" aria-label="Sugestões">
                        {sugestoes.map((x) => (
                          <button key={x} type="button" className={s.sugestao} disabled={a.enviando} onClick={() => escolher(x)}>{x}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className={s.conversa}>
                  <div className={s.conversaTopo}>
                    <p className={s.conversaTitulo}>{a.conversa.titulo}</p>
                    <BotaoCopiar
                      rotulo="Copiar conversa" testId="assistente-copiar-conversa"
                      copiar={() => copiarTexto(conversaComoTexto(a.conversa!.titulo, a.conversa!.mensagens, window.location.origin))}
                    />
                  </div>
                  <div className={s.lista} role="log" aria-live="polite" aria-label="Conversa com a assistente">
                    {mensagens.map((m, i, todas) => {
                      const novoTurno = i === 0 || todas[i - 1].papel !== m.papel;
                      return m.papel === "usuario" ? (
                        <div key={i} className={cx(s.msg, s.eu, novoTurno && s.turno)}>
                          <p className={s.bolha}>
                            <span className={s.sr}>Você: </span>
                            {m.texto}
                          </p>
                        </div>
                      ) : (
                        <Resposta
                          key={i} m={m} novoTurno={novoTurno}
                          ultima={i === todas.length - 1 && !a.enviando}
                          // no celular o painel cobre a tela: o link abre a tela e o painel fecha
                          onNavegar={() => { setGrande(false); if (telaCheia) a.fechar(); }}
                          // "Abrir em Fatos" fecha sempre: no computador o painel ficaria por
                          // cima do formulário de Fatos que a pessoa precisa conferir e salvar.
                          onAbrirFato={() => { setGrande(false); a.fechar(); }}
                          onTentarDeNovo={() => { marcarUso(); void a.tentarDeNovo(); }}
                        />
                      );
                    })}
                    {a.enviando ? (
                      <div className={cx(s.msg, s.dela, ultimaDe !== "assistente" && s.turno)}>
                        {ultimaDe !== "assistente" ? <Autor /> : null}
                        <span className={s.pontos} aria-hidden="true"><i /><i /><i /></span>
                        <span className={s.sr}>A assistente está digitando</span>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}
              <div ref={fim} />
            </div>

            {a.avisoDoShow ? <p className={s.avisoDoShow} role="status" data-testid="assistente-aviso-show">{a.avisoDoShow}</p> : null}
            {ditado.aviso ? <p id={idAvisoDoDitado} className={s.avisoDoShow} data-testid="assistente-aviso-ditado">{ditado.aviso}</p> : null}
            {/* Sempre montada: o leitor de tela só anuncia a mudança numa região que já existia. */}
            <span className={s.sr} role="status" data-testid="assistente-ditado-anuncio">{ditado.aviso ?? ""}</span>
            <form className={s.base} onSubmit={(e) => { e.preventDefault(); mandar(); }}>
              <div className={s.compositor}>
                <textarea
                  ref={campo}
                  className={s.entrada}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  rows={1}
                  maxLength={MAX_PERGUNTA}
                  placeholder="Pergunte qualquer coisa…"
                  aria-label="Pergunta para a assistente"
                  aria-describedby={ditado.aviso ? idAvisoDoDitado : undefined}
                  data-testid="assistente-input"
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); mandar(); } }}
                />
                <BotaoDeDitado ditado={ditado} />
                <button type="submit" className={s.enviar} disabled={!texto.trim() || a.enviando} aria-label="Enviar" data-testid="assistente-enviar">
                  <ArrowUp size={20} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </form>
          </div>
        </section>
      ) : null}
    </>
  );
}
