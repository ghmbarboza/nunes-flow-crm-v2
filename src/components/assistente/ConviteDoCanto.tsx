import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useLocation } from "react-router-dom";
import { Botao, BotaoLink } from "@/components/via";
import { minutosDoSistema } from "@/components/conexao/guiasDeAcesso";
import { comArtigo, linkDaConexao, useFerramentaExterna, useSistemasDaEmpresa, type LinhaFerramenta } from "@/lib/ferramentaExterna";
import { sistemaPorId, sistemaPorNome } from "@/lib/sistemas";
import { esquecerPrimeirosPassos } from "@/lib/voltaDaConexao";
import {
  ADIAR_CANAL_MS, ESTADO_VAZIO, TEXTO_DO_CONVITE, adiarConviteDoCanal, aoAceitar, aoDispensar, aoMostrar, chaveDoConvite, deveConvidar,
  deveConvidarCanal, diaDoConvite, erpEspera, gravarConvite, lerAdiamentoDoCanal, lerAdiamentosDoCanal, lerConvite, textosDoConviteDoCanal,
  type EstadoDoConvite,
} from "@/lib/assistente/convite";
import { ROTA_DOS_CANAIS, caminhoDoGuia, type StatusDoCanal } from "@/lib/channelStatus";
import { useChannelStatus } from "@/hooks/useChannelStatus";
import { useChannelAccounts } from "@/hooks/useChannelAccounts";
import { useZernioConfig } from "@/hooks/useZernioConfig";
import { useOrgId } from "@/hooks/useOrgId";
import { ID_CANTO } from "./BotaoDoCanto";
import { useEscondidoAoRolar } from "./useEscondidoAoRolar";
import s from "./ConviteDoCanto.module.css";

/** Quanto o convite espera depois que o canto aparece. */
export const ESPERA_CONVITE_MS = 600;
/** Quanto o "Agora não" do convite para continuar vale neste aparelho: 1 dia. */
export const ADIAR_CONTINUAR_MS = 24 * 60 * 60 * 1000;
export const TEXTO_CONTINUAR = "Eu guardei onde paramos. Falta pouco.";
/**
 * O teto da espera pelos dados do convite antes de avisar a decisão (`aoDecidir`):
 * o que não chegou até lá conta como nenhum convite. O Seu dia não espera mais que isso.
 */
export const TETO_DA_DECISAO_MS = 3000;
export const ROTULO_VER_MEU_DIA = "Ver meu dia";

/**
 * Os balões do canto, na ordem da fila: o do canal (sem WhatsApp, a atendente não recebe
 * mensagens), os outros 3 convites e, por último, o do Seu dia.
 */
export type TipoDoBalao = "canal" | "assistente" | "convite" | "continuar" | "seu_dia";

const TESTID_DO_BALAO: Readonly<Record<TipoDoBalao, string>> = {
  canal: "canto-convite-canal",
  assistente: "canto-assistente",
  convite: "canto-convite",
  continuar: "canto-continuar",
  seu_dia: "canto-seu-dia",
};

/** "Vamos conectar o Bling?"; sem nome, "Vamos conectar o seu sistema?". */
function tituloDoConvite(nome: string | null | undefined): string {
  return `Vamos conectar ${nome?.trim() ? comArtigo(nome) : "o seu sistema"}?`;
}

/** O tempo segue o sistema: Omie e Tiny 5 minutos, Bling 15, outro 10. */
function textoDoConvite(nome: string | null | undefined): string {
  const minutos = minutosDoSistema(sistemaPorNome(nome)?.id);
  return `Em cerca de ${minutos} minutos, a IA passa a trabalhar com os dados da sua empresa. Eu te guio em cada passo.`;
}

/** "Vamos terminar de conectar o Omie?"; sem nome, "… o seu sistema?". */
function tituloDoContinuar(nome: string | null | undefined): string {
  return `Vamos terminar de conectar ${nome?.trim() ? comArtigo(nome) : "o seu sistema"}?`;
}

/**
 * Rotas da casca: fora dela (a conversa de conexão, o Studio, a raiz) o convite não
 * aparece. O Seu dia também não abre sozinho fora dela (AssistentePainel).
 */
export function rotaDaCasca(pathname: string): boolean {
  return pathname !== "/" && !pathname.startsWith("/integracoes");
}

/** Configurações › Canais: lá a pessoa já está conectando o canal. */
/** As Conversas (`/whatsapp`, sem as subpáginas): sem canal, elas mostram o assistente de conexão. */
function naTelaDasConversas(pathname: string): boolean {
  return pathname === "/whatsapp" || pathname === "/whatsapp/";
}

function naTelaDosCanais(pathname: string): boolean {
  return pathname === ROTA_DOS_CANAIS || pathname.startsWith(`${ROTA_DOS_CANAIS}/`);
}

/**
 * O canal de atendimento para o convite do canto e o fim do tour: o status (com o que
 * falta, src/lib/channelStatus.ts) e se ele já chegou do banco. Enquanto as contas ou a
 * Zernio não chegaram, o status diria "não conectado" sem ser: quem lê espera o `pronto`.
 * As leituras são as mesmas do `useChannelStatus` (o cache as divide, sem pedido a mais).
 */
export function useCanalDoConvite(): { status: StatusDoCanal; pronto: boolean } {
  const status = useChannelStatus();
  const { data: contas } = useChannelAccounts();
  const { data: zernio } = useZernioConfig();
  return { status, pronto: contas !== undefined && zernio !== undefined };
}

/** A conversa de conexão que ficou no meio: a linha `conectando` mexida por último. */
function linhaParaContinuar(linhas: LinhaFerramenta[]): LinhaFerramenta | null {
  const quando = (l: LinhaFerramenta) => l.updated_at || l.created_at;
  return linhas
    .filter((l) => l.status === "conectando")
    .sort((a, b) => (quando(a) < quando(b) ? 1 : quando(a) > quando(b) ? -1 : 0))[0] ?? null;
}

const chaveAdiada = (id: string) => `via:continuar-conexao:${id}`;

/** A hora (ms) do último "Agora não" desta linha neste aparelho; null se não houve. */
function horaAdiada(id: string): number | null {
  try {
    const hora = Date.parse(window.localStorage.getItem(chaveAdiada(id)) ?? "");
    return Number.isNaN(hora) ? null : hora;
  } catch {
    // Sem localStorage (modo privado, cota): vale o que esta tela guardou.
    return null;
  }
}

function adiar(id: string): void {
  try {
    window.localStorage.setItem(chaveAdiada(id), new Date().toISOString());
  } catch {
    /* sem localStorage: fica só nesta tela (ver `adiadasAqui`) */
  }
}

/**
 * O que o convite do assistente precisa saber do painel. Vem por prop, e não do
 * contexto: o convite também é montado sem o provider do assistente.
 */
export interface AssistenteDoConvite {
  userId: string;
  /** A pessoa já abriu o painel alguma vez: já conhece o assistente. */
  cantoVisto: boolean;
  /** Já há conversa no banco: vale em qualquer aparelho. */
  jaConversou: boolean;
  /** As conversas ainda não chegaram: o convite não decide (nem pisca). */
  carregando: boolean;
  enviando: boolean;
  /** "Me mostra": abre o painel numa conversa nova com o pedido do convite. */
  aceitar: () => void;
}

/**
 * O balão do Seu dia (na tela estreita, ou com a pessoa já mexendo na tela): o último da
 * fila. Quem decide se ele vem é o painel (src/lib/assistente/aberturaDoDia.ts e
 * AssistentePainel); aqui ele só espera a vez.
 */
export interface SeuDiaDoCanto {
  /** A linha principal do dia (linhaPrincipal): o título do balão. */
  texto: string;
  /** "Ver meu dia": abre o painel no Seu dia. */
  aoAbrir: () => void;
  /** "Agora não" e Esc. */
  aoDispensar: () => void;
  /** O balão entrou na tela: o dia conta daqui, não de quando a regra deixou. */
  aoMostrar?: () => void;
}

interface Props {
  /**
   * O canto está na tela e é dele: o tour não está ativo e já foi visto, não é a
   * chegada e o painel está fechado. Vale para todos. Quem decide é o painel.
   */
  mostrar: boolean;
  /** Quem vê é admin: só os convites (o do canal, o do primeiro dia, o do sistema da empresa e o de continuar). */
  admin: boolean;
  /** Sem ela, só os convites do sistema da empresa (o comportamento de antes). */
  assistente?: AssistenteDoConvite;
  /** O balão do Seu dia, o último da fila; null quando o painel não o pediu. */
  seuDia?: SeuDiaDoCanto | null;
  /**
   * Avisado uma vez por carga com o convite que a fila mostra (ou null), quando os
   * dados do convite chegaram ou o teto passou. Só entre os convites: o balão do
   * Seu dia nunca é avisado. O Seu dia espera este aviso para decidir se abre sozinho.
   */
  aoDecidir?: (tipo: TipoDoBalao | null) => void;
}

/** O que o balão mostra: o do assistente, o convite pendente, o de continuar ou o do Seu dia. */
interface Convite {
  tipo: TipoDoBalao;
  /** Muda quando é outro convite: a entrada espera de novo. */
  chave: string;
  titulo: string;
  /** O do assistente não tem texto: o título já diz tudo. */
  texto: string;
  /** Sem link, o botão principal é um botão: o do assistente abre o painel aqui mesmo. */
  link: string | null;
  rotuloAbrir: string;
  abrir: () => void;
  agoraNao: () => void;
}

/**
 * Os convites do canto: um balão branco colado ao botão do canto (à esquerda dele no
 * computador, acima no celular), com a setinha apontando para ele. Um de cada
 * vez, e o pendente ganha.
 *
 * O convite para conectar aparece só para quem disse na conversa do onboarding
 * que usa um sistema (a linha `a_conectar` de `ferramentas_da_empresa`, ou este
 * aparelho enquanto a tabela não existe) e ainda não abriu nem dispensou o
 * convite (src/lib/ferramentaExterna.ts). "Começar agora" leva à conversa
 * "Conectar meu sistema" (com o id da ferramenta, quando ela vem do banco) e não
 * volta a aparecer neste aparelho; "Agora não" e Esc dispensam no banco (em
 * qualquer aparelho).
 *
 * O convite para continuar chama de volta quem começou a conversa e saiu no
 * meio (a linha `conectando` mais recente): "Continuar" volta à conversa daquela
 * linha, que retoma onde parou. "Agora não" e Esc escondem por 1 dia, só neste
 * aparelho: a conversa segue no meio e vale lembrar de novo depois. Depois do
 * "Agora não" no pendente, ele espera a próxima rota: dois convites seguidos na
 * mesma tela seriam insistência.
 *
 * Enquanto a tabela não existe no banco, nenhum dos dois aparece: a conversa
 * ainda não teria onde guardar a conexão.
 *
 * O convite do assistente (src/lib/assistente/convite.ts) ganha dos dois: no dia
 * em que ele aparece, os outros esperam o dia seguinte (um balão por dia).
 * "Me mostra" abre o painel com o pedido; "Agora não" e Esc guardam o dia.
 *
 * O convite do canal vem antes de todos: sem o WhatsApp conectado, a atendente não
 * recebe mensagens. Sem nada começado, chama para conectar; com a conexão no meio
 * (a `pendencia` de src/lib/channelStatus.ts), diz o que falta. "Conectar" (ou
 * "Continuar") leva a Configurações › Canais já no guia certo e tira o balão desta
 * carga; "Agora não" e Esc escondem por 1 dia neste aparelho, e os outros balões
 * esperam a próxima rota. Enquanto o status do canal não chega, a fila espera (até o
 * teto): ele diria "não conectado" sem ser.
 *
 * Os convites são só de admin. O balão do Seu dia (para todos) vem por último,
 * quando o painel o pede e nenhum convite está na vez: "Ver meu dia" abre o painel;
 * "Agora não" e Esc o dispensam.
 */
export function ConviteDoCanto({ mostrar, admin, assistente, seuDia, aoDecidir }: Props) {
  const { pathname } = useLocation();
  const ferramenta = useFerramentaExterna();
  const sistemas = useSistemasDaEmpresa();
  const escondido = useEscondidoAoRolar(pathname);
  const semTabela = ferramenta.semTabela || sistemas.semTabela;
  // Sem a tabela no banco (a migration não chegou), a conversa de conexão não abre: o convite espera.
  const pendente = admin && ferramenta.usa && ferramenta.registro?.convite === "pendente" && !semTabela;

  // "Agora não" no continuar: o localStorage guarda a hora; esta tela também, se ele falhar.
  const [adiadasAqui, setAdiadasAqui] = useState<Record<string, number>>({});
  const [, setRelogio] = useState(0);
  // A rota onde o pendente levou "Agora não": nela, o de continuar não vem logo atrás.
  const [dispensouEm, setDispensouEm] = useState<string | null>(null);
  if (dispensouEm !== null && dispensouEm !== pathname) setDispensouEm(null);
  const linha = !admin || pendente || semTabela || dispensouEm === pathname ? null : linhaParaContinuar(sistemas.linhas);
  const hora = linha ? Math.max(horaAdiada(linha.id) ?? -Infinity, adiadasAqui[linha.id] ?? -Infinity) : -Infinity;
  const ate = Number.isFinite(hora) ? hora + ADIAR_CONTINUAR_MS : null;
  const adiada = ate !== null && Date.now() < ate;
  // Passado o dia com a tela aberta, o convite volta sem precisar recarregar.
  useEffect(() => {
    if (!adiada || ate === null) return;
    const t = window.setTimeout(() => setRelogio((n) => n + 1), Math.max(0, ate - Date.now()));
    return () => window.clearTimeout(t);
  }, [adiada, ate]);

  // O estado do convite do assistente: o aparelho guarda; esta tela também, se ele falhar.
  const quem = assistente?.userId ?? null;
  const [memoria, setMemoria] = useState<{ quem: string | null; estado: EstadoDoConvite }>(() => ({
    quem,
    estado: quem ? lerConvite(quem) : ESTADO_VAZIO,
  }));
  if (memoria.quem !== quem) setMemoria({ quem, estado: quem ? lerConvite(quem) : ESTADO_VAZIO });
  const estadoAssistente = memoria.quem === quem ? memoria.estado : ESTADO_VAZIO;
  const estadoRef = useRef(estadoAssistente);
  estadoRef.current = estadoAssistente;
  const mudarConvite = useCallback((f: (e: EstadoDoConvite) => EstadoDoConvite) => {
    if (!quem) return;
    const novo = f(estadoRef.current);
    if (novo === estadoRef.current) return;
    estadoRef.current = novo;
    setMemoria({ quem, estado: novo });
    gravarConvite(quem, novo);
  }, [quem]);
  // Outra aba deu "Agora não" ou aceitou: esta relê, para não gravar por cima com o estado velho.
  useEffect(() => {
    if (!quem) return;
    const aoMudar = (ev: StorageEvent) => {
      // `key` nulo: a outra aba limpou o armazenamento todo.
      if (ev.key !== null && ev.key !== chaveDoConvite(quem)) return;
      const lido = lerConvite(quem);
      estadoRef.current = lido;
      setMemoria({ quem, estado: lido });
    };
    window.addEventListener("storage", aoMudar);
    return () => window.removeEventListener("storage", aoMudar);
  }, [quem]);
  const hoje = diaDoConvite(new Date());
  const hojeRef = useRef(hoje);
  hojeRef.current = hoje;

  const raiz = useRef<HTMLElement>(null);
  const devolverFoco = () => {
    // Quem estava no convite volta para o botão do canto, não para o começo da página.
    if (raiz.current?.contains(document.activeElement)) document.getElementById(ID_CANTO)?.focus();
  };

  // O teto da espera pelos dados (a decisão do Seu dia e a vez do canal, abaixo).
  const [esgotou, setEsgotou] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setEsgotou(true), TETO_DA_DECISAO_MS);
    return () => window.clearTimeout(t);
  }, []);

  // O canal (WhatsApp): o "Agora não" fica no aparelho, por 1 dia; esta tela também guarda,
  // se o armazenamento falhar. "Conectar" tira o convite desta carga: a pessoa foi conectar.
  const orgId = useOrgId();
  const canal = useCanalDoConvite();
  const [canalAdiadoAqui, setCanalAdiadoAqui] = useState<number | null>(null);
  const [canalAberto, setCanalAberto] = useState(false);
  // A rota onde o canal levou "Agora não": nela, nenhum outro balão vem logo atrás.
  const [canalDispensouEm, setCanalDispensouEm] = useState<string | null>(null);
  if (canalDispensouEm !== null && canalDispensouEm !== pathname) setCanalDispensouEm(null);
  const horaCanal = Math.max((orgId ? lerAdiamentoDoCanal(orgId) : null) ?? -Infinity, canalAdiadoAqui ?? -Infinity);
  const canalAte = Number.isFinite(horaCanal) ? horaCanal + ADIAR_CANAL_MS : null;
  const agora = Date.now();
  const canalAdiado = canalAte !== null && agora < canalAte;
  useEffect(() => {
    if (!canalAdiado || canalAte === null) return;
    const t = window.setTimeout(() => setRelogio((n) => n + 1), Math.max(0, canalAte - Date.now()));
    return () => window.clearTimeout(t);
  }, [canalAdiado, canalAte]);
  const doCanal = deveConvidarCanal({
    admin,
    pronto: canal.pronto,
    estado: canal.status.estado,
    adiadoAte: canalAte,
    agora,
    aberto: canalAberto,
    adiamentos: orgId ? lerAdiamentosDoCanal(orgId) : 0,
  });
  // O canal ainda não chegou: a fila espera (até o teto), para o balão da vez não ser
  // trocado pelo do canal logo depois de entrar. Depois do "Agora não" nele, os outros
  // esperam a próxima rota: dois balões seguidos na mesma tela seriam insistência.
  const canalEspera = admin && !canal.pronto && !esgotou;
  const depoisDoCanal = canalDispensouEm === pathname;
  const filaParada = canalEspera || depoisDoCanal;

  // A precedência sai antes da espera de 600 ms: o balão que entra é o que fica.
  // A fila segue só as regras: o tour visto e a rota da casca entram pelo `mostrar` e
  // pelo `pode` (abaixo), que dizem se o balão vai à tela. Assim a decisão do Seu dia
  // não muda com o painel aberto ou o voo de passagem.
  const doAssistente = !!assistente && deveConvidar({
    admin,
    tourVisto: true,
    cantoVisto: assistente.cantoVisto,
    jaConversou: assistente.jaConversou,
    carregando: assistente.carregando,
    enviando: assistente.enviando,
    naCasca: true,
    hoje,
    estado: estadoAssistente,
  });
  // Os outros esperam enquanto o do assistente não decidiu e no dia em que ele apareceu.
  const outrosEsperam = !!assistente && (assistente.carregando || erpEspera(estadoAssistente, hoje));

  let convite: Convite | null = null;
  if (doCanal) {
    const pendencia = canal.status.pendencia ?? null;
    const textos = textosDoConviteDoCanal(pendencia);
    convite = {
      tipo: "canal",
      // Sem a pendência: o texto acompanha o que falta sem o balão entrar de novo.
      chave: "canal",
      titulo: textos.titulo,
      texto: textos.texto,
      // Configurações › Canais já no guia que resolve (src/lib/channelStatus.ts).
      link: caminhoDoGuia(pendencia),
      rotuloAbrir: textos.rotuloAbrir,
      abrir: () => setCanalAberto(true),
      agoraNao: () => {
        devolverFoco();
        if (orgId) adiarConviteDoCanal(orgId);
        setCanalAdiadoAqui(Date.now());
        setCanalDispensouEm(pathname);
      },
    };
  } else if (filaParada) {
    convite = null;
  } else if (doAssistente && assistente) {
    convite = {
      tipo: "assistente",
      // Com a pessoa: outra conta na mesma tela espera os 600 ms de novo.
      chave: `assistente:${assistente.userId}`,
      titulo: TEXTO_DO_CONVITE,
      texto: "",
      link: null,
      rotuloAbrir: "Me mostra",
      // Aceito não volta, mesmo se o show falhar: a resposta com o link é o plano B.
      abrir: () => {
        mudarConvite(aoAceitar);
        assistente.aceitar();
      },
      agoraNao: () => {
        devolverFoco();
        mudarConvite((e) => aoDispensar(e, hoje));
      },
    };
  } else if (outrosEsperam) {
    convite = null;
  } else if (pendente) {
    convite = {
      tipo: "convite",
      // Sem o id: quando o banco responde com a linha, o balão já na tela não entra de novo.
      chave: "convite",
      titulo: tituloDoConvite(ferramenta.nome),
      texto: textoDoConvite(ferramenta.nome),
      link: linkDaConexao(ferramenta.id),
      rotuloAbrir: "Começar agora",
      // O link leva à conversa; o clique só marca que o convite foi aceito. Uma ida
      // (ou volta) antiga dos Primeiros passos não vale para quem entra por aqui.
      abrir: () => {
        esquecerPrimeirosPassos();
        ferramenta.marcarConvite("aberto");
      },
      agoraNao: () => {
        devolverFoco();
        setDispensouEm(pathname);
        ferramenta.marcarConvite("dispensado");
      },
    };
  } else if (linha && !adiada) {
    const id = linha.id;
    const nome = linha.nome?.trim() || sistemaPorId(linha.sistema)?.nome || null;
    convite = {
      tipo: "continuar",
      chave: `continuar:${id}`,
      titulo: tituloDoContinuar(nome),
      texto: TEXTO_CONTINUAR,
      link: linkDaConexao(id),
      rotuloAbrir: "Continuar",
      // Como no "Começar agora": a conversa sai para o painel, não para os Primeiros passos.
      abrir: () => esquecerPrimeirosPassos(),
      agoraNao: () => {
        devolverFoco();
        adiar(id);
        setAdiadasAqui((a) => ({ ...a, [id]: Date.now() }));
      },
    };
  }

  // O que a fila decidiu entre os convites: o balão do Seu dia nunca conta como convite.
  // O do assistente que já apareceu hoje e saiu da fila (dispensado ou aceito) ainda é o
  // balão do dia: o aparelho guarda o dia, e com ele o Seu dia não abre (um balão por dia).
  const tipoDaFila = convite?.tipo ?? (assistente && erpEspera(estadoAssistente, hoje) ? "assistente" : null);
  // Por último, o do Seu dia: só quando nenhum convite está na vez nem esperando o dia seguinte.
  if (!convite && !outrosEsperam && !filaParada && seuDia) {
    const doDia = seuDia;
    convite = {
      tipo: "seu_dia",
      chave: "seu_dia",
      titulo: doDia.texto,
      texto: "",
      link: null,
      rotuloAbrir: ROTULO_VER_MEU_DIA,
      abrir: () => doDia.aoAbrir(),
      agoraNao: () => {
        devolverFoco();
        doDia.aoDispensar();
      },
    };
  }

  // A decisão, uma vez por carga: quando os dados do convite chegaram (o canal, as conversas
  // da assistente e os sistemas da empresa, prontos ou sem tabela) ou quando o teto passou.
  // Quem não é admin não tem convite: decide na hora. O que não chegou conta como nenhum.
  const dadosProntos =
    !admin || (canal.pronto && (!assistente || !assistente.carregando) && (sistemas.pronto || semTabela));
  const decidiu = useRef(false);
  const aoDecidirRef = useRef(aoDecidir);
  aoDecidirRef.current = aoDecidir;
  const temQuemOuve = !!aoDecidir;
  useEffect(() => {
    if (decidiu.current || !temQuemOuve || !(dadosProntos || esgotou)) return;
    decidiu.current = true;
    aoDecidirRef.current?.(tipoDaFila);
  }, [temQuemOuve, dadosProntos, esgotou, tipoDaFila]);

  // Em Configurações › Canais e nas Conversas (que mostram o assistente de conexão sem
  // canal), com o canal por conectar, o canto fica quieto: a pessoa já está conectando.
  // Nas Conversas, o "Conectar" do convite levaria para Canais e jogaria fora o que ela
  // já digitou no assistente.
  const conectandoAqui =
    (naTelaDosCanais(pathname) || naTelaDasConversas(pathname)) && admin && canal.pronto && canal.status.estado !== "conectado";
  const pode = mostrar && !!convite && rotaDaCasca(pathname) && !conectandoAqui;
  const chave = pode && convite ? convite.chave : null;

  // A entrada vem um instante depois do canto (e de novo quando é outro convite). A
  // região do anúncio já existe desde que o convite pode aparecer: texto presente na
  // montagem não é lido.
  const [pronto, setPronto] = useState<string | null>(null);
  useEffect(() => {
    if (!chave) {
      setPronto(null);
      return;
    }
    const t = window.setTimeout(() => setPronto(chave), ESPERA_CONVITE_MS);
    return () => window.clearTimeout(t);
  }, [chave]);

  const tecla = (ev: KeyboardEvent<HTMLElement>) => {
    if (ev.key !== "Escape" || ev.defaultPrevented) return;
    ev.preventDefault();
    convite?.agoraNao();
  };

  const visivel = !!chave && pronto === chave && !escondido;
  const testid = TESTID_DO_BALAO[convite?.tipo ?? "convite"];

  // A aparição conta quando o balão entra na tela, não quando a regra deixa. O dia vem
  // pela ref: a virada do dia com o balão aberto não conta outra.
  const assistenteNaTela = visivel && convite?.tipo === "assistente";
  useEffect(() => {
    if (assistenteNaTela) mudarConvite((e) => aoMostrar(e, hojeRef.current));
  }, [assistenteNaTela, mudarConvite]);

  // O do Seu dia também: o dia dele conta quando o balão entra na tela.
  const seuDiaNaTela = visivel && convite?.tipo === "seu_dia";
  const aoMostrarSeuDia = useRef(seuDia?.aoMostrar);
  aoMostrarSeuDia.current = seuDia?.aoMostrar;
  useEffect(() => {
    if (seuDiaNaTela) aoMostrarSeuDia.current?.();
  }, [seuDiaNaTela]);

  return (
    <>
      {pode ? (
        <span className={s.sr} role="status" aria-live="polite">
          {visivel && convite ? [convite.titulo, convite.texto].filter(Boolean).join(" ") : ""}
        </span>
      ) : null}
      {visivel && convite ? (
        <aside
          ref={raiz}
          className={s.convite}
          data-identidade="via"
          data-testid={testid}
          data-convite-do-canto=""
          aria-labelledby={`${testid}-titulo`}
          onKeyDown={tecla}
        >
          <span className={s.seta} aria-hidden="true" />
          <h2 id={`${testid}-titulo`} className={s.titulo}>
            {convite.titulo}
          </h2>
          {convite.texto ? <p className={s.texto}>{convite.texto}</p> : null}
          <div className={s.acoes}>
            {convite.link ? (
              <BotaoLink to={convite.link} variante="principal" onClick={convite.abrir} data-testid={`${testid}-abrir`}>
                {convite.rotuloAbrir}
              </BotaoLink>
            ) : (
              <Botao variante="principal" onClick={convite.abrir} data-testid={`${testid}-abrir`}>
                {convite.rotuloAbrir}
              </Botao>
            )}
            <Botao variante="discreto" onClick={convite.agoraNao} data-testid={`${testid}-agora-nao`}>
              Agora não
            </Botao>
          </div>
        </aside>
      ) : null}
    </>
  );
}
