/**
 * O que a assistente diz na conversa de conectar o sistema. Os textos são os do
 * doc aprovado (D/almir/textos-da-conversa.md); onde o doc não tem fala (o
 * "Me explica de novo", o nome de um sistema fora do catálogo, os erros sem
 * linha na tabela), a fala segue a mesma régua: pt-BR, frases curtas, 1ª
 * pessoa, sem termo técnico, sem travessão, "Não deu para…" + remédio.
 */
import { comArtigo } from "@/lib/ferramentaExterna";
import { numeroVisivel, passoVisivel, type PassoDaJornada, type PassoVisivel } from "./jornada";

/** "Oi, Almir!" ou só "Oi!". */
const oi = (nome: string | null) => (nome ? `Oi, ${nome}!` : "Oi!");
const comNome = (frase: string, nome: string | null) => (nome ? `${frase}, ${nome}!` : `${frase}!`);
/** O artigo de cada parte da chave, como o doc fala: "a “App Key”", "o “Client ID”", "o “Token”". */
export const artigo = (rotulo: string) => (/^(app\s?(key|secret)|chave|senha)/i.test(rotulo.trim()) ? "a" : "o");
/** "inteira" ou "inteiro", com o artigo do termo. */
const inteiro = (rotulo: string) => (artigo(rotulo) === "a" ? "inteira" : "inteiro");
/** "primeira", "segunda"…: a parte da chave. */
const ORDINAIS = ["primeira", "segunda", "terceira", "quarta", "quinta"];

export const TEXTOS = {
  /** "Oi, Almir!" ou só "Oi!" (a primeira fala, quando ela não começa com as boas-vindas). */
  oi: (nome: string | null) => oi(nome),
  /** Parou depois de conferir, antes de ligar. */
  retomadaFim: (nome: string | null) => (nome ? `Bem-vindo de volta, ${nome}. Falta só ligar a conexão.` : "Bem-vindo de volta. Falta só ligar a conexão."),
  /** A tabela ainda não existe no banco (a migration não chegou). */
  semTabela: "Esta parte ainda está sendo preparada. Volte em breve.",
  /** Não deu para ler a conexão (não é a internet). */
  naoAbriu: "Não deu para abrir a conversa agora. Tente de novo em alguns segundos.",
  /** Uma exceção inesperada no meio da conversa. */
  naoContinuou: "Não deu para continuar agora. Tente de novo.",

  // Passo 1
  /** Depois de "Trocar" (ela já cumprimentou). */
  qualSistemaDeNovo: "Tudo bem. Qual sistema você quer conectar?",
  /** Na retomada (também a de quem parou depois de "Trocar"), ou depois da planilha (a primeira fala já foi). */
  qualSistemaCurto: "Qual sistema você quer conectar?",
  outroSistema: "Outro sistema",
  /** O que ele "diz" quando toca em "Trocar". */
  trocarDeSistema: "Trocar de sistema",
  /** Planilha não é sistema para esta conversa: os dados entram pela importação. */
  planilha: (nome: string) =>
    `Você me contou que usa ${comArtigo(nome)}. Planilha não precisa desta conexão: os seus clientes entram pela importação de planilha. Toque em “Trazer por planilha”.`,
  planilhaEscrita: "Planilha não precisa desta conexão: os seus clientes entram pela importação de planilha, em Configurações › Importação.",
  /** O botão que leva à importação de planilha (Configurações › Importação › Arquivo). */
  trazerPorPlanilha: "Trazer por planilha",
  usoOutroSistema: "Uso outro sistema",
  naoSabe: "Sem problema. Abra o programa que você usa para lançar pedidos ou emitir notas. O nome costuma aparecer no alto da tela ou na aba do navegador.",
  qualNome: "Qual é o nome do seu sistema? Escreva aqui embaixo.",
  naoEntendiSistema: "Não entendi o nome. Toque num dos sistemas acima ou escreva só o nome, como “Bling”.",

  // Passo 2: o manual, por dentro do acesso
  /** A linha do campo enquanto ela prepara a conexão (o manual do catálogo é lido em silêncio). */
  preparando: (sistema: string) => `Preparando a conexão com o ${sistema}…`,
  /** Ele mandou a chave enquanto ela esperava o manual: a chave fica, o manual ainda falta. */
  recebiAChaveFaltaManual: (sistema: string) =>
    `Já recebi a chave. Agora falta o manual do ${sistema}: cole aqui o texto ou o link, ou envie o arquivo.`,
  /** A retomada de quem parou esperando o suporte: um "Paramos" só, com a etapa certa. */
  retomadaSuporte: (nome: string | null, sistema: string) =>
    `Bem-vindo de volta${nome ? `, ${nome}` : ""}. Paramos esperando a resposta do suporte do ${sistema}.`,
  /** A retomada de quem parou esperando outro manual (sem a mensagem para o suporte). */
  retomadaOutroManual: (nome: string | null, sistema: string) =>
    `Bem-vindo de volta${nome ? `, ${nome}` : ""}. Paramos esperando o manual do ${sistema}.`,
  /** Depois da retomada esperando o suporte (ele já voltou). */
  esperandoOSuporte: "Se eles já responderam, cole aqui o que mandaram, ou envie o arquivo.",
  /** Retomada depois de colar o manual: o texto colado não fica guardado (pode ter a chave no meio). */
  coleDeNovo: "Por segurança, eu não guardo o texto que você colou. Cole de novo aqui embaixo, ou envie o arquivo.",
  /** "Enviar de outro jeito" quando ele ainda não viu a mensagem para o suporte. */
  outroJeitoComMensagem: (sistema: string) => `Se for mais fácil, peça o manual ao suporte do ${sistema}. Eu já escrevi a mensagem.`,
  outroJeito: "Cole aqui o texto ou o link do manual, ou envie o arquivo.",
  /** O manual do catálogo não serviu: a falha é nossa. */
  catalogoPedirManual: (sistema: string) =>
    `O manual que eu tenho do ${sistema} pode estar desatualizado. O suporte do ${sistema} manda o atual, e eu já escrevi a mensagem.`,
  /** Ele escreveu algo curto, sem link, no lugar do manual. */
  combinado:
    "Combinado. Eu guardo onde paramos. Quando o suporte responder, cole aqui o que mandarem, ou envie o arquivo. Se quiser sair agora, toque em “Continuar depois”, lá no alto.",
  lendoManual: "Lendo o manual…",
  etapasLeitura: ["Abrindo o manual", "Procurando o que a IA pode ver", "Separando por área da empresa"],
  lendoLink: "Abrindo o link que você mandou…",
  arquivoManual: "PDF ou texto, até 2 MB",
  enviarArquivo: "Enviar o arquivo",
  exemploColar: "Cole aqui o texto ou o link que o suporte mandou",

  // Passo 2: a chave colada
  /** No passo a passo, na parte que pede o campo, ele escreveu outra coisa. "Quando tiver o “Client ID”…", "Quando tiver a “App Key”…". */
  coleQuandoTiverAParte: (rotulo: string | null) => (rotulo ? `Quando tiver ${artigo(rotulo)} “${rotulo}”, cole aqui embaixo.` : "Quando tiver a chave, cole aqui embaixo."),
  /** No passo a passo, numa parte sem campo, ele escreveu outra coisa. */
  toqueEmPronto: "Quando terminar esta parte, toque em “Pronto”. Se travou, toque em “Não achei”.",
  /** O mesmo, na parte com "Abrir o {sistema}": ali não há o botão "Pronto". */
  escrevaPronto: "Quando terminar esta parte, escreva “pronto” aqui embaixo. Se travou, toque em “Não achei”.",
  /** O aplicativo próprio (Bling), quando ele escreve outra coisa no lugar do valor. */
  quandoTiverOClientId: "Quando tiver o “Client ID”, o nome do aplicativo, cole aqui embaixo.",
  quandoTiverOClientSecret: "Quando tiver o “Client Secret”, a senha do aplicativo, cole aqui embaixo.",
  /** Depois de "não aceitou essa chave", ele escreveu "não" ou "voltar". */
  chaveDepois: "Tudo bem. Quando tiver a chave nova, cole aqui embaixo. Se quiser sair agora, toque em “Continuar depois”, lá no alto.",
  exemploChave: "Cole a chave aqui",
  exemploChaveNova: "Cole a chave nova aqui",
  exemploCampo: (rotulo: string) => `Cole ${artigo(rotulo)} “${rotulo}” aqui`,

  // Aplicativo próprio (o sistema só conecta por um aplicativo criado na conta do cliente)
  aplicativoProprio: (sistema: string) =>
    `O ${sistema} só conecta por um aplicativo seu, criado na sua conta do ${sistema}. Eu te mostro como criar. Você só faz isso uma vez.`,
  comoCriarAplicativo: (sistema: string) => `Como criar o aplicativo no ${sistema}`,
  linkDeVolta: (sistema: string) => `Quando o ${sistema} pedir o link de volta (ou “link de redirecionamento”), cole este:`,
  tituloLinkDeVolta: "Link de volta",
  copiarLink: "Copiar link",
  /** Sem o endereço do servidor no app: não há link para mostrar. */
  semLinkDeVolta: "Não achei o link de volta deste Flow CRM. Toque em “Precisa de ajuda?”, lá no alto, e o suporte do Flow CRM te passa o link.",
  coleOClientId: (sistema: string) =>
    `Quando o aplicativo estiver pronto, cole o “Client ID”, o nome do aplicativo para o ${sistema}, aqui embaixo. Ele fica guardado com segurança, e ninguém consegue vê-lo depois.`,
  /** O segundo campo do aplicativo, quando ele cola os dois de novo. */
  coleOClientSecret: "Agora cole o “Client Secret”, a senha do aplicativo, aqui embaixo.",
  naoAcheiOAplicativo: "Não achei",
  ondeFicaOAplicativo: (sistema: string) =>
    `O “Client ID”, o nome do aplicativo, e o “Client Secret”, a senha do aplicativo, aparecem no ${sistema}, na tela do aplicativo que você criou. Se não achar, toque em “Precisa de ajuda?”, lá no alto.`,
  colarDeNovo: "Colar de novo",
  /** Na retomada com o aplicativo já guardado: mostra o link de volta e pede os dois campos outra vez. */
  colarAplicativoDeNovo: "Colar o aplicativo de novo",
  /** A retomada depois de abrir a tela do sistema: se lá deu erro, o caminho é conferir o aplicativo e colar de novo. */
  seDeuErroLa: (sistema: string) =>
    `Se o ${sistema} mostrou um erro na tela dele, toque em “Colar o aplicativo de novo”. Eu mostro o link de volta para você conferir no aplicativo. Depois, você cola outra vez o “Client ID”, o nome do aplicativo, e o “Client Secret”, a senha do aplicativo.`,
  /** O aviso de "Link copiado" para o leitor de tela (o cartão do link de volta). */
  linkCopiado: "Link copiado.",
  entrarDeNovo: "Entrar de novo",

  /** Na autorização (Bling), o que ele escreveu não foi "sim". */
  toqueEmEntrar: (sistema: string) => `Quando estiver pronto, toque em “Entrar com o ${sistema}”.`,
  entrarCom: (sistema: string) => `Entrar com o ${sistema}`,
  abrindoSistema: (sistema: string) => `Abrindo a tela do ${sistema}…`,
  /** A volta da tela do sistema, enquanto a autorização é guardada (o código do Bling vale 30 segundos). */
  terminandoAutorizacao: (sistema: string) => `Guardando a autorização do ${sistema}…`,

  // Passo 3: a conferência
  deuCerto: (nome: string | null) => comNome("Deu certo", nome),
  esperando: (sistema: string) => `Esperando o ${sistema}…`,

  // Fim
  pronto: (sistema: string) => `Pronto! O ${sistema} está conectado. O que muda a partir de hoje:`,
  /** Sem nada no "O que muda a partir de hoje": só o pronto. */
  prontoSemMudancas: (sistema: string) => `Pronto! O ${sistema} está conectado.`,
  mudancas: {
    clientes: () => "A IA reconhece os seus clientes quando eles chamam no WhatsApp.",
    produtos: () => "A IA responde se tem o produto e quanto custa.",
    /** Produtos sem estoque na leitura: só o preço. */
    produtos_sem_estoque: () => "A IA responde quanto custa cada produto.",
    lancar_venda: (sistema: string) => `Toda venda que você fecha aparece no ${sistema} sozinha.`,
    cadastrar_cliente: (sistema: string) => `Os clientes novos que chegam pelo WhatsApp aparecem no ${sistema} sozinhos.`,
  } as Record<string, (sistema: string) => string>,
  voltarPlataforma: "Voltar para a plataforma",
  ligando: (sistema: string) => `Ligando a conexão com o ${sistema}…`,

  // Conexão que já estava ligada (pelo Studio ou numa conversa anterior)
  jaConectada: (sistema: string) => `O ${sistema} já está conectado.`,
  oQueFazer: "O que você quer fazer?",
  feitaPelaEquipe: "Essa conexão foi feita pela equipe técnica.",
  querConferir: "Quer que eu confira se está tudo funcionando?",
  conferirDeNovo: "Conferir de novo",
  trocarChave: "Trocar a chave de acesso",
  desconectarBotao: "Desconectar",
  cancelar: "Cancelar",
  confirmarDesconectar: (sistema: string) =>
    `Desconectar o ${sistema}? A IA para de ver os seus clientes e produtos do ${sistema} e para de lançar vendas lá. Nada é apagado no ${sistema}.`,
  desconectado: (sistema: string) =>
    `Pronto. Desconectei o ${sistema}. Para ligar de novo, toque em “Conectar de novo”, em Configurações › Integrações.`,
  naoDesconectou: (sistema: string) => `Tudo bem, o ${sistema} continua conectado.`,
  chaveNovaFunciona: "A chave nova está funcionando.",

  // Conexão desligada (desconectada no Studio ou pelo dono)
  desligada: (sistema: string) => `A conexão com o ${sistema} está desligada. Vamos ligar de novo?`,
  conectarDeNovo: "Conectar de novo",

  // O sistema já está ligado por outro caminho (um destino que esta conversa não criou): ela não mexe nele.
  conectadoPorOutroCaminho: (sistema: string) =>
    `O ${sistema} já está conectado por outro caminho, e eu não mexo nessa conexão. Quer que eu confira se ela está funcionando?`,

  // Respostas por texto quando a conversa espera um toque
  toqueNumBotao: "Toque num dos botões acima, ou escreva “tentar de novo”.",
  toqueNumaOpcao: "Toque numa das opções acima.",

  // Erros
  pedirAjuda: "Pedir ajuda",
  /** O suporte do Flow CRM (o WhatsApp de Configurações › Geral), para não confundir com o suporte do sistema. */
  falarComOSuporte: "Falar com o suporte do Flow CRM",
  tentarDeNovo: "Tentar de novo",

  /* ---------- Jornada de 3 passos (doc de 15/11, seção "Proposta") ---------- */

  // Passo 1
  /** Sistema já conhecido (convite ou onboarding): o porquê e o tempo, sem pergunta. */
  boasVindas: (nome: string | null, sistema: string, minutos: number) =>
    `${oi(nome)} Vamos conectar ${comArtigo(sistema)} para a IA conhecer os seus clientes e produtos. São 3 passos, uns ${minutos} minutos.`,
  /** Sistema desconhecido: a pergunta já é a primeira fala. */
  qualSistemaComOi: (nome: string | null) => `${oi(nome)} Qual sistema você quer conectar?`,
  exemploNomeDoSistema: "Escreva o nome do sistema",
  /** Escolheu um do catálogo no cartão. */
  vamosConectar: (sistema: string, minutos: number) => `Vamos conectar ${comArtigo(sistema)}. Leva uns ${minutos} minutos.`,
  /** Ele mandou só a chave, sem o nome do sistema (ela fica na memória desta visita). */
  recebiAChave: "Já recebi a chave. Qual é o nome do sistema?",
  /** Mandou o link do manual de um sistema do catálogo. */
  naoPrecisoDoManual: (sistema: string) => `Não preciso do manual do ${sistema}: eu já tenho.`,
  trocar: "Trocar",

  // Passo 2: acesso com chave
  jaTemAChave: (sistema: string) => `Você já tem a chave de acesso do ${sistema}?`,
  jaTenho: "Já tenho",
  meAjudaAEncontrar: "Me ajuda a encontrar",
  fazerDepois: "Fazer depois",
  exemploSeJaTiver: "Cole a chave aqui, se já tiver",
  coleAChaveAqui: "Cole a chave aqui embaixo.",
  /**
   * Chave de mais de uma parte, com o artigo do termo: "Cole a “App Key”, a primeira parte da chave, aqui embaixo.",
   * "Cole o “Token”, a primeira parte da chave, aqui embaixo." / "Agora a “App Secret”, a segunda parte da chave."
   */
  coleAParte: (rotulo: string, indice: number) =>
    indice === 0
      ? `Cole ${artigo(rotulo)} “${rotulo}”, a primeira parte da chave, aqui embaixo.`
      : `Agora ${artigo(rotulo)} “${rotulo}”, a ${ORDINAIS[indice] ?? `${indice + 1}ª`} parte da chave.`,
  /**
   * A parte colada não parece inteira: "Essa parte parece incompleta. No Omie, copie a “App Key” inteira e cole aqui embaixo."
   * Com termo masculino: "Esse valor parece incompleto. No Bling, copie o “Client ID” inteiro e cole aqui embaixo."
   */
  parteIncompleta: (sistema: string, rotulo: string | null) =>
    !rotulo
      ? `Essa chave parece incompleta. No ${sistema}, copie a chave inteira e cole aqui embaixo.`
      : artigo(rotulo) === "a"
        ? `Essa parte parece incompleta. No ${sistema}, copie a “${rotulo}” inteira e cole aqui embaixo.`
        : `Esse valor parece incompleto. No ${sistema}, copie o “${rotulo}” ${inteiro(rotulo)} e cole aqui embaixo.`,
  /** Escreveu outra coisa no campo da chave. */
  coleQuandoTiverOuAjuda: "Quando tiver a chave, cole aqui embaixo. Se não sabe onde ela fica, toque em “Me ajuda a encontrar”.",
  /** A linha embaixo do campo da chave; o endereço fica em "Ver detalhes". */
  ajudaDoCampo: (sistema: string) => `Fica guardada com segurança e só vai para o ${sistema}.`,
  /** A mesma linha no aplicativo próprio (Bling): o que ele cola ali é o “Client ID” e o “Client Secret”, não a chave. */
  ajudaDoCampoDoAplicativo: (sistema: string) => `O que você colar aqui fica guardado com segurança e só vai para o ${sistema}.`,
  detalheDoCampo: (host: string) => `Endereço: ${host}`,
  fazerDepoisFala: "Combinado. Eu guardo onde paramos. Quando quiser continuar, eu te chamo no canto da tela, ou você volta por Configurações › Integrações.",
  queroSeguir: "Quero seguir",
  agoraNao: "Agora não",
  custoAgoraNao: "Tudo bem. Se mudar de ideia, é só voltar aqui por Configurações › Integrações. Os seus clientes também podem vir por planilha.",
  /** O começo do passo a passo. Se ela já explicou o que é a chave (ele perguntou), não repete. */
  comecoDoGuia: (sistema: string, jaExplicou: boolean) =>
    jaExplicou
      ? "Vou te mostrar onde a chave fica, uma parte de cada vez. Deixe esta tela aberta."
      : `A chave de acesso é uma senha que o ${sistema} cria só para o Flow CRM. Vou te mostrar onde ela fica, uma parte de cada vez. Deixe esta tela aberta.`,
  naoAcheiParte: "Não achei",
  verEmVideo: "Ver em vídeo",
  /** "Não achei" numa parte sem dica no catálogo. */
  naoAcheiSemDica: "Sem problema. Peça ajuda que eu já deixo a mensagem pronta.",
  meMostraComo: "Me mostra como",
  meMostraPassoAPasso: "Me mostra passo a passo",
  /** O segundo erro no mesmo ponto: ela desacelera. */
  aindaNaoDeu: "Ainda não deu. Vamos achar a chave juntos, uma parte de cada vez?",
  /** 4 minutos parado num cartão, uma vez por ponto. */
  parado: "Está tudo certo por aí? Se travou, eu te ajudo.",
  /** O plano que a análise achou no manual de um sistema fora do catálogo, antes do passo a passo. */
  planoDoManual: (plano: string) => plano,

  // Passo 2: Bling, o aplicativo próprio
  aplicativoDoSistema: (sistema: string) =>
    `O ${sistema} pede um passo a mais: criar um “aplicativo” seu dentro dele. É uma autorização com nome, e você só faz isso uma vez.`,
  aplicativoNoCelular: "Essa parte é mais fácil no computador. Se estiver no celular, toque em “Continuar depois”, lá no alto, e continue de lá.",
  soAutorizar: (sistema: string) =>
    `Agora é só autorizar. Toque em “Entrar com o ${sistema}”, entre com o seu usuário e toque em “Autorizar”. O ${sistema} volta para cá sozinho.`,
  /** O campo aberto desde o começo do passo a passo do aplicativo. */
  exemploClientId: "Cole aqui o “Client ID”, quando tiver",
  /** A volta da tela do sistema, quando deu certo. */
  autorizouCurto: (sistema: string) => `O ${sistema} autorizou.`,

  // Passo 2: o manual, fora do catálogo
  procurandoOManual: (sistema: string) =>
    `Ainda não conheço o ${sistema}. Vou procurar o manual de conexão dele, o guia que ele publica para outros programas.`,
  exemploLinkDoManual: "Se tiver o link do manual, cole aqui",
  /** Ele já mandou o link do manual (junto do nome, ou no meio da busca): o que já chegou não é pedido de novo. */
  vouLerOManualQueMandou: (sistema: string) => `Ainda não conheço o ${sistema}. Vou ler o manual que você mandou.`,
  exemploOutroLinkDoManual: "Se tiver outro link do manual, cole aqui",
  /** Ele escreveu algo curto (não é link, chave nem pergunta) enquanto ela procura ou lê o manual. */
  aindaProcurando: "Ainda estou procurando o manual. Se tiver o link, cole aqui.",
  aindaLendo: "Ainda estou lendo o manual. Falta pouco.",
  lendoFalta: (sistema: string) => `Lendo o manual do ${sistema}. Falta menos de 1 minuto.`,
  naoAcheiNaInternet: (sistema: string) => `Não achei o manual do ${sistema} na internet. Quem tem é o suporte do ${sistema}, e eu já escrevi o pedido.`,
  quandoResponderemCole: "Quando responderem, cole aqui o que mandarem, ou envie o arquivo. Eu guardo onde paramos.",

  // Passo 3: conferência e fim
  conferindoSoLendo: (sistema: string) => `Conferindo o ${sistema}. Só leio, nada muda lá.`,
  perguntaFazer: {
    lancar_venda: (sistema: string) =>
      `Quer que a IA também lance no ${sistema} as vendas que você fechar no Flow CRM? O cliente e o pedido aparecem lá sozinhos.`,
    cadastrar_cliente: (sistema: string) => `Quer que a IA também cadastre no ${sistema} os clientes novos que chegam pelo WhatsApp?`,
  } as Record<string, (sistema: string) => string>,
  simFazer: { lancar_venda: "Sim, pode lançar", cadastrar_cliente: "Sim, pode cadastrar" } as Record<string, string>,
  aindaNaoDa: "Ainda não dá:",

  // Retomada
  /** "Bem-vindo de volta, Almir. Paramos no acesso do Omie, na parte 3 de 4." */
  retomadaOnde: (nome: string | null, onde: string) => `Bem-vindo de volta${nome ? `, ${nome}` : ""}. Paramos ${onde}.`,

  // Conexão ligada: mudar o que a IA faz
  mudarOQueFaz: "Mudar o que a IA faz",
  marqueOQueFaz: (sistema: string) => `O que a IA pode fazer no ${sistema}? Marque e toque em “Salvar”.`,
  salvar: "Salvar",
  exemploSalvar: "Toque em “Salvar” quando terminar",
  toqueEmSalvar: "Quando terminar, toque em “Salvar” no cartão acima.",
  soLe: (sistema: string) => `Pronto. A IA só lê o ${sistema}, sem mudar nada lá.`,
  agoraFaz: "Pronto. A partir de agora:",
} as const;

/** Os 3 passos da barra e do painel ("Passo 2 de 3 · Acesso"). */
export const PASSOS_DA_BARRA: readonly { chave: PassoVisivel; rotulo: string; painel: string }[] = [
  { chave: "sistema", rotulo: "Seu sistema", painel: "Sistema" },
  { chave: "acesso", rotulo: "Acesso", painel: "Acesso" },
  { chave: "conferencia", rotulo: "Conferência", painel: "Conferência" },
];

/**
 * Onde a conversa parou, com a preposição ("no acesso do Omie, na parte 3 de 4"),
 * para a retomada. `parte` e `total`: o passo a passo por partes.
 */
export function ondeParou(passo: PassoDaJornada, sistema: string, parte?: number | null, total?: number | null): string {
  const visivel = passoVisivel(passo);
  if (visivel === "sistema") return "na escolha do sistema";
  if (visivel === "conferencia") return "na conferência";
  // A parte vale de 1 até o total: o que vier fora disso fica sem a parte.
  const valida = parte != null && total != null && Number.isInteger(parte) && parte >= 0 && parte < total;
  const naParte = valida ? `, na parte ${parte + 1} de ${total}` : "";
  return `no acesso do ${sistema}${naParte}`;
}

/** Os motivos que as functions devolvem, mais os da conversa (manual ilegível, o sistema não deixa). */
export type MotivoDoErro =
  | "sem_tabela"
  | "nao_abriu"
  | "nao_preparou"
  | "nao_gravou_escolha"
  | "nao_desconectou"
  | "nao_continuou"
  | "chave_recusada"
  | "sem_permissao"
  | "nao_encontrado"
  | "demorou"
  | "pediu_espera"
  | "recusou_dados"
  | "rede"
  | "receita_invalida"
  | "outro"
  | "manual_ilegivel"
  | "sistema_nao_deixa"
  | "autorizacao_negada"
  | "nao_guardou"
  | "nao_ligou"
  | "nao_leu"
  | "nao_gravou"
  | "recusou"
  | "expirou"
  | "outra_pessoa"
  | "ja_conectada"
  // Aplicativo próprio: o `iniciar` sem o Client ID e o Secret, ou fora do endereço publicado; o sistema recusou o aplicativo na volta.
  | "sem_aplicativo"
  | "sem_endereco"
  | "credenciais_recusadas"
  // Guarda do domínio (preparar) e "Conectado" só depois de conferir (ativar).
  | "dominio_nao_aprovado"
  | "falta_conferir";

/** O link ou o texto que não deu para ler (sem o cartão de erro, sem a planilha). */
export const TEXTOS_MANUAL_ILEGIVEL = "Não consegui ler esse manual. Tente enviar o PDF ou copiar e colar o texto.";

/** O que fazer depois do erro: o botão principal leva a um destes caminhos. */
export type RemedioDoErro = "tentar" | "outra_chave" | "outro_manual" | "falar" | "espera" | "suporte" | "voltar";

export interface ErroDaConversa {
  motivo: MotivoDoErro;
  mensagem: string;
  /** O rótulo do botão principal; vazio quando ela mesma tenta de novo. */
  acao: string;
  remedio: RemedioDoErro;
  /** Oferece "Trazer por planilha" junto (o sistema não deixa ler, ou a chave não pode ver). */
  planilha?: boolean;
}

/** "clientes" → "Clientes"; a área que a chave não pode ver vai na frase do sem_permissao. */
const NOME_DA_AREA: Record<string, string> = { clientes: "Clientes", produtos: "Produtos", pedidos: "Pedidos" };

export interface OpcoesDoErro {
  area?: string | null;
  /** O sistema pede autorização na tela dele (Bling), não chave colada. */
  autorizacao?: boolean;
  /** Existe o suporte para falar (o número do WhatsApp da ajuda). */
  temPessoa?: boolean;
  /** O sistema é do catálogo: o manual é nosso, a falha também. */
  catalogo?: boolean;
  /** O que o servidor disse, em português (a autorização que não abriu). */
  doServidor?: string | null;
}

/**
 * A fala de cada motivo (tabela "Quando algo dá errado" do doc aprovado). Na
 * autorização (Bling), a chave recusada pede para entrar de novo, não para colar.
 * Sem o número do suporte, nenhuma fala promete o suporte: o remédio é a
 * mensagem pronta para o suporte do sistema.
 */
export function erroPorMotivo(motivo: MotivoDoErro, sistema: string, opcoes: OpcoesDoErro = {}): ErroDaConversa {
  const area = NOME_DA_AREA[opcoes.area ?? ""] ?? "Clientes";
  switch (motivo) {
    case "sem_tabela":
      return { motivo, mensagem: TEXTOS.semTabela, acao: TEXTOS.voltarPlataforma, remedio: "tentar" };
    case "nao_abriu": {
      const servidor = opcoes.doServidor?.trim();
      return servidor && servidor.length <= 240
        ? { motivo, mensagem: `${servidor.replace(/[.!]?$/, ".")} Você pode tentar de novo mais tarde; eu guardo onde paramos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" }
        : { motivo, mensagem: `Não deu para abrir a tela do ${sistema} agora. Tente de novo em alguns minutos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    }
    case "nao_preparou":
      return { motivo, mensagem: `Não deu para preparar a conexão com o ${sistema} agora. Tente de novo em alguns minutos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "nao_gravou_escolha":
      return { motivo, mensagem: "Não deu para guardar o que você marcou. Tente de novo em alguns segundos.", acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "nao_desconectou":
      return { motivo, mensagem: `Não deu para desconectar o ${sistema} agora. Tente de novo em alguns minutos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "nao_continuou":
      return { motivo, mensagem: TEXTOS.naoContinuou, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "chave_recusada":
      return opcoes.autorizacao
        ? { motivo, mensagem: `O ${sistema} não aceitou a autorização. Entre de novo com o seu usuário e toque em Autorizar.`, acao: TEXTOS.entrarCom(sistema), remedio: "outra_chave" }
        : { motivo, mensagem: `O ${sistema} não aceitou essa chave. Confira se você copiou a chave inteira, sem espaço no começo ou no fim. Se ela for antiga, crie uma nova.`, acao: "Colar outra chave", remedio: "outra_chave" };
    case "sem_permissao":
      return opcoes.autorizacao
        ? { motivo, mensagem: `O ${sistema} autorizou, mas o aplicativo não pode ver os ${area.toLocaleLowerCase("pt-BR")}. No ${sistema}, abra o aplicativo que você criou e marque as permissões (os “escopos”) de ${area}. Salve o aplicativo e toque em “Entrar com o ${sistema}”.`, acao: TEXTOS.entrarCom(sistema), remedio: "outra_chave", planilha: true }
        : { motivo, mensagem: `A chave entrou, mas não pode ver os ${area.toLocaleLowerCase("pt-BR")}. No ${sistema}, edite a chave e libere “${area}”.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar", planilha: true };
    case "demorou":
      return { motivo, mensagem: `O ${sistema} está demorando para responder. Isso costuma passar em alguns minutos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "pediu_espera":
      return { motivo, mensagem: `O ${sistema} pediu para esperarmos um pouco. Eu tento de novo sozinha em 1 minuto.`, acao: "", remedio: "espera" };
    case "nao_encontrado":
    case "receita_invalida":
    case "recusou_dados":
      // Do catálogo: o manual é nosso. Com o suporte, ele olha; sem, o suporte do sistema manda o atual.
      if (opcoes.catalogo) {
        return opcoes.temPessoa
          ? { motivo, mensagem: `Não deu para ler os seus dados no ${sistema}. O erro é do nosso lado: o manual que eu tenho do ${sistema} pode estar desatualizado. O suporte do Flow CRM olha isso com você.`, acao: TEXTOS.falarComOSuporte, remedio: "falar" }
          : { motivo, mensagem: `Não deu para ler os seus dados no ${sistema}. O erro é do nosso lado: o manual que eu tenho do ${sistema} pode estar desatualizado.`, acao: "Pedir o manual atual", remedio: "outro_manual" };
      }
      if (motivo === "nao_encontrado") {
        return { motivo, mensagem: `Não achei o seu ${sistema} no endereço do manual. Isso acontece quando o manual é de outra versão do sistema.`, acao: "Enviar outro manual", remedio: "outro_manual" };
      }
      return opcoes.temPessoa
        ? { motivo, mensagem: `Não deu para ler os seus dados no ${sistema} com esse manual. Envie outro manual, ou peça ajuda e o suporte do Flow CRM olha com você.`, acao: "Enviar outro manual", remedio: "outro_manual" }
        : { motivo, mensagem: `Não deu para ler os seus dados no ${sistema} com esse manual. Envie outro manual, se tiver, ou peça o manual atual ao suporte do ${sistema}.`, acao: "Enviar outro manual", remedio: "outro_manual" };
    case "rede":
      return { motivo, mensagem: "Parece que a internet caiu. Confira a conexão e tente de novo.", acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "manual_ilegivel":
      // O texto não é um manual de conexão (às vezes o sistema nem tem um): a planilha é a outra saída.
      return { motivo, mensagem: `${TEXTOS_MANUAL_ILEGIVEL} Se o ${sistema} não tiver esse manual, os seus clientes também podem vir por planilha.`, acao: "Enviar de outro jeito", remedio: "outro_manual", planilha: true };
    case "sistema_nao_deixa":
      return opcoes.temPessoa
        ? { motivo, mensagem: `Pelo manual, o ${sistema} não deixa outros programas verem os seus dados. O suporte do Flow CRM pode procurar outro caminho com você. Os seus clientes também podem vir por planilha.`, acao: TEXTOS.falarComOSuporte, remedio: "falar", planilha: true }
        : { motivo, mensagem: `Pelo manual, o ${sistema} não deixa outros programas verem os seus dados. Se quiser, eu escrevo uma mensagem para o suporte do ${sistema} perguntando se existe outro caminho. Os seus clientes também podem vir por planilha.`, acao: "Mensagem para o suporte", remedio: "suporte", planilha: true };
    case "autorizacao_negada":
      return { motivo, mensagem: `Não deu para autorizar a conexão no ${sistema}. Entre de novo e toque em Autorizar. Se não der certo, peça ajuda.`, acao: TEXTOS.entrarCom(sistema), remedio: "outra_chave" };
    case "nao_guardou":
      return { motivo, mensagem: "Não deu para guardar a chave agora. Tente de novo em alguns segundos.", acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "nao_ligou":
      return { motivo, mensagem: `Não deu para ligar a conexão com o ${sistema} agora. Tente de novo em alguns minutos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "nao_leu":
      return { motivo, mensagem: `Não deu para ler o manual do ${sistema} agora. Tente de novo em alguns minutos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "nao_gravou":
      return { motivo, mensagem: "Não deu para guardar onde paramos. Tente de novo em alguns segundos.", acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "recusou":
      return { motivo, mensagem: `Não deu para conectar: na tela do ${sistema}, o “Autorizar” não foi tocado. Toque em Tentar de novo e, lá, toque em “Autorizar”.`, acao: TEXTOS.tentarDeNovo, remedio: "outra_chave" };
    case "expirou":
      return { motivo, mensagem: `A autorização no ${sistema} venceu antes de terminar. Isso acontece quando a tela do ${sistema} fica aberta por muito tempo. Toque em “Entrar de novo” para abrir a tela outra vez.`, acao: TEXTOS.entrarDeNovo, remedio: "outra_chave" };
    case "outra_pessoa":
      return { motivo, mensagem: `A autorização no ${sistema} foi feita por outra pessoa. Ela precisa ser feita por quem está usando o Flow CRM aqui. Toque em Tentar de novo para entrar no ${sistema} e autorizar.`, acao: TEXTOS.tentarDeNovo, remedio: "outra_chave" };
    case "sem_aplicativo":
      return {
        motivo,
        mensagem: `Não achei guardados aqui o “Client ID”, o nome do aplicativo do ${sistema}, e o “Client Secret”, a senha do aplicativo. Cole os dois de novo para continuar.`,
        acao: TEXTOS.colarDeNovo, remedio: "outra_chave",
      };
    case "sem_endereco":
      // A volta do sistema só chega ao endereço publicado: na prévia, a pessoa não estaria logada quando ele voltar.
      return { motivo, mensagem: `Para entrar com o ${sistema}, abra o Flow CRM pelo endereço publicado, o mesmo que você usa no dia a dia, e não pela prévia do Lovable. Depois, tente de novo.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
    case "credenciais_recusadas":
      return {
        motivo,
        mensagem: `O ${sistema} não aceitou o aplicativo. No ${sistema}, abra o aplicativo e confira o “Client ID”, o nome do aplicativo, o “Client Secret”, a senha do aplicativo, e o link de volta, o “Link de redirecionamento”. Depois, cole o “Client ID” e o “Client Secret” de novo.`,
        acao: TEXTOS.colarDeNovo, remedio: "outra_chave",
      };
    case "dominio_nao_aprovado":
      // O endereço da receita não é o aprovado: tentar de novo não muda nada; o caminho é outro manual.
      return { motivo, mensagem: `Esse manual manda a chave para um endereço que não é do ${sistema}. Por segurança, eu não uso esse manual. Envie outro manual, ou peça ajuda.`, acao: "Enviar outro manual", remedio: "outro_manual" };
    case "falta_conferir":
      // Ligar sem conferir não passa: repetir o "ligar" não adianta, é preciso conferir (ou entrar) de novo.
      return opcoes.autorizacao
        ? { motivo, mensagem: `Antes de ligar, entre de novo com o ${sistema}. A autorização precisa ser renovada.`, acao: TEXTOS.entrarCom(sistema), remedio: "outra_chave" }
        : { motivo, mensagem: `Antes de ligar, preciso conferir o ${sistema} de novo. Nada muda lá.`, acao: TEXTOS.conferirDeNovo, remedio: "tentar" };
    case "ja_conectada":
      return { motivo, mensagem: TEXTOS.conectadoPorOutroCaminho(sistema), acao: TEXTOS.conferirDeNovo, remedio: "tentar" };
    case "outro":
    default:
      return { motivo: "outro", mensagem: `Não deu para conferir o ${sistema} agora. Tente de novo em alguns minutos.`, acao: TEXTOS.tentarDeNovo, remedio: "tentar" };
  }
}

/**
 * O arquivo do manual que não deu para ler: grande demais (o link resolve), um
 * PDF que é foto (sem texto) ou ilegível.
 */
export function falaDoArquivo(motivo: string, nome: string): string {
  const pdf = /\.pdf$/i.test(nome);
  if (motivo === "grande") return "Esse arquivo passa de 2 MB. Se o manual estiver num site, cole o link aqui. Se não, copie e cole o texto.";
  if (motivo === "vazio" && pdf) return "Esse PDF parece ser uma foto do manual, e eu não consigo ler o texto dele. Se o manual estiver num site, cole o link aqui, ou copie e cole o texto.";
  return TEXTOS_MANUAL_ILEGIVEL;
}

/**
 * "Me explica de novo" (e a resposta a "o que é isso?"): o mesmo passo, com
 * outras palavras. O manual e a escolha do que a IA ganha são trabalho dela,
 * dentro do acesso. `ligada`: a conexão já está ligada (o fim depois de ligar).
 * `vaiPerguntar`: no fim, antes de ligar, ainda vem a pergunta do que a IA faz
 * (sem ela, a fala não promete a pergunta).
 */
export function explicarDeNovo(passo: PassoDaJornada, sistema: string | null, autorizacao = false, ligada = false, vaiPerguntar = true): string {
  const s = sistema ?? "seu sistema";
  switch (passo) {
    case "abertura":
    case "sistema":
      return "Quero saber o nome do programa que você abre para cadastrar um cliente, lançar um pedido ou emitir uma nota. Se for o Bling, o Omie ou o Tiny, é só tocar nele. Se for outro, escreva o nome como aparece na tela.";
    case "manual":
      return `Todo sistema tem um guia que explica como outros programas podem conversar com ele. Eu leio esse guia para saber o que a IA consegue ver no ${s}. Se eu não achar, o suporte do ${s} manda: você só copia a minha mensagem e cola a resposta aqui.`;
    case "ganhos":
    case "chave":
      return autorizacao
        ? `O ${s} só conecta por um “aplicativo” seu, uma autorização com nome que você cria dentro do ${s}. No aplicativo vai o link de volta, que eu mostro de novo aqui embaixo. Depois, você copia o “Client ID” e o “Client Secret”, o nome e a senha do aplicativo, e cola aqui. Por fim, toca em “Entrar com o ${s}”: o ${s} abre uma tela dele, você toca em “Autorizar” e ele volta para cá sozinho. A sua senha fica só com o ${s}.`
        : `A chave de acesso é como uma senha feita só para a IA. Você cria essa chave dentro do ${s}, copia e cola aqui. Assim a IA entra sem usar a sua senha, e você pode desligar quando quiser.`;
    case "conferir":
      return `Agora eu só leio alguns dados do ${s} para ter certeza de que tudo funciona. Não mudo nada lá. Se algo não der certo, eu digo o motivo e o que fazer.`;
    case "fim":
    default:
      if (ligada) return `Está tudo ligado. A IA já usa os dados do ${s} que você liberou. Para desligar, vá em Configurações › Integrações.`;
      return vaiPerguntar
        ? `A leitura do ${s} deu certo. Falta ligar a conexão. Antes, eu pergunto se a IA também pode fazer algo no ${s} por você. Se você disser que não, ela só lê, e dá para mudar depois.`
        : `A leitura do ${s} deu certo. Falta só ligar a conexão.`;
  }
}

/**
 * A mensagem para o suporte do sistema quando o manual diz que ele não deixa
 * outros programas verem os dados: pergunta se existe outro caminho. Os termos
 * técnicos vão entre aspas porque quem lê é o suporte.
 */
export function mensagemNaoDeixa({ sistema, empresa, nome }: { sistema: string; empresa: string | null; nome: string | null }): string {
  return [
    `Olá! Sou cliente do ${sistema}${empresa ? ` na empresa ${empresa}` : ""}. Quero conectar o meu ${sistema} a outro programa que uso, o Flow CRM, da Viver de IA, para ele ver os meus clientes e produtos.`,
    `Pelo manual de conexão de vocês (também chamado de "documentação da API"), não achei como outro programa pode ler esses dados. Existe outro caminho? Se existir, vocês podem me enviar o link ou o PDF?`,
    "Obrigado!",
    nome ?? "",
  ].filter(Boolean).join("\n");
}

/**
 * A mensagem pronta para o suporte do sistema no aplicativo próprio (Bling):
 * pede ajuda para criar o aplicativo e as permissões, não uma chave. Os termos
 * técnicos vão entre aspas porque quem lê é o suporte.
 */
export function mensagemDoAplicativoParaOSuporte({ sistema, empresa, nome }: { sistema: string; empresa: string | null; nome: string | null }): string {
  const e = empresa?.trim();
  const n = nome?.trim();
  return [
    `Olá! Sou cliente do ${sistema}${e ? ` na empresa ${e}` : ""}. Quero conectar o meu ${sistema} a outro programa que uso, o Flow CRM, da Viver de IA. Para isso, preciso criar um aplicativo meu no ${sistema}. Vocês podem me enviar:`,
    '1. o passo a passo para criar um aplicativo privado e pegar o "Client ID" e o "Client Secret" dele;',
    '2. quais permissões ("escopos") o aplicativo precisa para ler os meus clientes e produtos.',
    "Obrigado!",
    ...(n ? [n] : []),
  ].join("\n");
}

/** A mensagem do WhatsApp para a equipe: quem, o sistema, o passo e o que deu errado. */
export function mensagemParaAEquipe({ nome, empresa, sistema, passo, erro }: {
  nome: string | null;
  empresa: string | null;
  sistema: string | null;
  passo: PassoDaJornada;
  erro: string | null;
}): string {
  const atual = PASSOS_DA_BARRA.find((p) => p.chave === passoVisivel(passo));
  const quem = [nome ? `Sou ${nome}` : "Sou cliente", empresa ? `da empresa ${empresa}` : null].filter(Boolean).join(", ");
  const onde = atual ? `Parei no passo ${numeroVisivel(passo)} de 3 (${atual.rotulo}).` : "";
  return [
    `Olá! ${quem}. Estou conectando ${sistema ? `o ${sistema}` : "o sistema da empresa"} ao Flow CRM e preciso de ajuda.`,
    onde,
    erro ? `O que apareceu: ${erro}` : "",
  ].filter(Boolean).join("\n");
}
