import { BRAND_TONES, BUSINESS_SECTORS, SETUP_STEPS, SKIPPED_PREFIX, type SetupStepKey } from "@/hooks/useSetup";
import { interpretarEscolha, type Opcao } from "./interpretar";
import { comArtigo, guardarFerramenta, interpretarFerramenta, mesmoSistema, situacaoDoSistema } from "@/lib/ferramentaExterna";

export type { Opcao } from "./interpretar";

/**
 * O roteiro da conversa de configuração.
 *
 * O onboarding segue a ordem Assistente (e a chave da Anthropic) → Seu negócio
 * → Seu CRM → Seus dados → Atendente → Canal → Plataforma. A conversa acontece
 * em duas visitas, cada uma numa fase:
 * - parte "negocio": o oi, o nome (se o cadastro não trouxe) e o negócio numa
 *   resposta só (a IA extrai nome, setor, público, tom…). Termina numa fala de
 *   passagem para a tela do CRM planejado.
 * - parte "atendente", depois dos dados: a atendente escrita a partir do que foi
 *   contado, o funil (só para quem seguiu sem guardar o modelo do CRM, que já
 *   fecha a etapa do funil), a pergunta do sistema e a despedida.
 * Tudo se responde escrevendo (nunca clicando), e as alternativas vão dentro da
 * frase, nunca como lista. `interpretar.ts` traduz a resposta. A única exceção
 * combinada é a chave da Anthropic, quando a IA falta na hora de escrever a
 * atendente: ela é formulário, num diálogo fora dos balões (ChaveNaConversa).
 *
 * O canal NÃO é conversa: chave de API é coisa de formulário, com "testar
 * conexão" antes de seguir. A tela do canal (TelaCanal) vem depois da conversa,
 * e o preparo depois dela. Conta antiga que já passou pelo canal vai direto da
 * conversa ao preparo.
 *
 * Este arquivo é só o roteiro (dados + ramificações), sem React. Cada turno
 * pertence a uma etapa do assistente (`SETUP_STEPS`), e é a etapa que
 * continua sendo gravada em `setup_progress`: "Refazer os primeiros passos", o
 * checklist de Primeiros passos e a retomada de onde parou seguem iguais.
 *
 * As partes que fazem algo (entender o negócio, escrever a atendente, aplicar
 * o funil) são turnos `acao`: roteiros em código, em `acoes/`, que também só
 * conversam.
 */

/**
 * As duas visitas da conversa: a do negócio (antes do CRM planejado) e a da
 * atendente (depois dos dados). Cada uma é uma fase do onboarding.
 */
export type ParteDaConversa = "negocio" | "atendente";

export interface ContextoConversa {
  /** A visita em curso: só os turnos dela entram na conversa. */
  parte: ParteDaConversa;
  /** A fase abriu numa reabertura do onboarding, não vinda da fase anterior. */
  retomada?: boolean;
  /**
   * A pessoa voltou a esta parte pelo "Voltar" da barra: ela já está fechada. A conversa mostra o
   * que está guardado e deixa mudar, em vez de pular para a frente sozinha.
   */
  revisao?: boolean;
  perfil: { full_name?: string | null; phone?: string | null } | null;
  org: Record<string, unknown> | null;
  agente: { agent_name?: string | null } | null;
  /** Respostas dadas nesta sessão, por id de turno. */
  respostas: Record<string, string>;
  /** `setup_progress.completed_steps`, com as marcas `pulado:`. */
  concluidas: string[];
  /** Onde a conversa recomeça: a primeira etapa dela ainda aberta (`etapaDeRetomada`). */
  retomarEm: SetupStepKey;
  /**
   * O sistema de onde os dados já vêm (um sistema conectado ou conectando, ou o
   * CRM conectado), para a pergunta do sistema dizer "além do X". Null sem nenhum.
   */
  sistemaDeOrigem?: string | null;
}

/**
 * `fala` é balão sem resposta: a conversa segue sozinha para o próximo turno.
 * `texto` é resposta livre; `escolha` é resposta livre interpretada como uma
 * das opções; `acao` é um roteiro em código (acoes/) que conversa por conta
 * própria até terminar.
 */
export type TipoTurno = "fala" | "texto" | "escolha" | "acao";
export type Acao = "negocio" | "atendente" | "funil";

export interface Turno {
  id: string;
  etapa: SetupStepKey;
  tipo: TipoTurno;
  /** O que a plataforma diz. Várias strings viram vários balões; vazio, nenhum. */
  fala: (ctx: ContextoConversa) => string | string[];
  /** Onde a resposta é gravada: `perfil.<coluna>` ou `org.<coluna>`. */
  campo?: string;
  /** Transformação antes de gravar na organização (ex.: setor "outro:<descrição>"). */
  gravar?: (valor: string, ctx: ContextoConversa) => Record<string, unknown>;
  obrigatorio?: boolean;
  multilinha?: boolean;
  max?: number;
  /** Exemplo mostrado como placeholder do campo de texto. */
  exemplo?: (ctx: ContextoConversa) => string;
  /** Como a resposta em branco aparece no balão (perguntas opcionais). */
  pular?: string;
  /** escolha: as opções que a resposta pode significar. Nunca viram lista na tela: a pergunta já diz as alternativas. */
  opcoes?: (ctx: ContextoConversa) => Opcao[];
  /** escolha: como perguntar de novo quando a resposta não foi entendida. */
  reformular?: (ctx: ContextoConversa) => string;
  /** escolha: o que gravar quando o texto não bate com opção nenhuma (resposta livre vale). */
  livre?: (texto: string) => string;
  /** A visita em que o turno entra. Sem valor, nas duas (só a abertura). */
  parte?: ParteDaConversa;
  /** Só entra na conversa quando vale (além da parte). */
  quando?: (ctx: ContextoConversa) => boolean;
  /** Id do próximo turno. Sem isso, o seguinte da lista cujo `quando` vale. */
  proximo?: (ctx: ContextoConversa, resposta: string) => string | undefined;
  /** Comentário curto da plataforma logo depois da resposta. */
  reacao?: (resposta: string, ctx: ContextoConversa) => string | undefined;
  /** Etapas marcadas como puladas por causa desta resposta. */
  pularEtapas?: (resposta: string) => SetupStepKey[];
  acao?: Acao;
  /** data-testid do campo de resposta. */
  testid?: string;
  /**
   * Gravação só deste navegador (localStorage), fora de `setup_progress`: a
   * pergunta do sistema da empresa é um convite, não dado do CRM. Nunca roda
   * quando a pessoa pulou.
   */
  guardarLocal?: (valor: string, ctx: ContextoConversa) => void;
  /** O par do `guardarLocal` para quando a pessoa pulou a pergunta (nenhum valor a guardar em `setup_progress`). */
  aoPular?: (ctx: ContextoConversa) => void;
}

export const primeiroNome = (nome?: string | null) => (nome ?? "").trim().split(/\s+/)[0] ?? "";

const idDaOrg = (ctx: ContextoConversa) => (typeof ctx.org?.id === "string" ? ctx.org.id : null);
const nome = (ctx: ContextoConversa) => primeiroNome(ctx.respostas["voce.nome"] ?? ctx.perfil?.full_name);
/** Nome da empresa como está (vazio quando ainda não se sabe). */
export const nomeDaEmpresa = (ctx: ContextoConversa) => (ctx.respostas["empresa.nome"] ?? (ctx.org?.name as string | undefined) ?? "").trim();
/** O nome respondido é o do sistema de onde os dados já vêm: ele já está ligado, não há o que guardar. */
const ehDaOrigem = (nomeDoSistema: string, ctx: ContextoConversa) => mesmoSistema(nomeDoSistema, ctx.sistemaDeOrigem);

/**
 * A reação ao nome do sistema: se a conexão dele já existe (pelo que já foi lido
 * de ferramentas_da_empresa), diz em que pé ela está em vez de prometer o guia.
 * O sistema de origem (um CRM conectado, que não está em ferramentas_da_empresa)
 * conta como conectado.
 */
function reacaoAoSistema(nomeDoSistema: string, ctx: ContextoConversa): string {
  const situacao = situacaoDoSistema(idDaOrg(ctx), nomeDoSistema);
  if (situacao === "conectada" || (ehDaOrigem(nomeDoSistema, ctx) && situacao !== "conectando" && situacao !== "desconectada")) {
    return `A conexão com ${comArtigo(nomeDoSistema)} já está pronta.`;
  }
  if (situacao === "conectando") return `A conexão com ${comArtigo(nomeDoSistema)} já começou. Ela continua em Configurações › Integrações.`;
  if (situacao === "desconectada") return `A conexão com ${comArtigo(nomeDoSistema)} foi desligada. Dá para ligar de novo em Configurações › Integrações.`;
  return `Anotado: ${nomeDoSistema}. Depois do tour, eu te guio para conectar. Leva uns 10 minutos.`;
}

/** Guarda a resposta do sistema, menos quando ela é o próprio sistema de origem (não vira convite). */
function guardarSistema(resposta: { usa: boolean | null; nome: string | null }, ctx: ContextoConversa): void {
  if (resposta.usa && resposta.nome && ehDaOrigem(resposta.nome, ctx)) return;
  guardarFerramenta(idDaOrg(ctx), resposta);
}

/** Os exemplos da pergunta, sem o sistema de origem: "além do Bling… Por exemplo, Omie ou Tiny." */
function exemplosDeSistema(origem: string | null | undefined): string {
  const lista = ["Bling", "Omie", "Tiny"].filter((s) => !mesmoSistema(s, origem));
  return lista.length > 1 ? `${lista.slice(0, -1).join(", ")} ou ${lista.at(-1)}` : lista.join("");
}
const empresa = (ctx: ContextoConversa) => nomeDaEmpresa(ctx) || "sua empresa";

/** O valor cru do setor: resposta desta sessão, senão o do banco. */
const setorCru = (ctx: ContextoConversa) => ctx.respostas["empresa.setor"] ?? (ctx.org?.business_sector as string | undefined) ?? "";

/** Setor canônico (sem a descrição de "outro"). */
export function setorDe(ctx: ContextoConversa): string {
  const escolhido = setorCru(ctx);
  return escolhido.startsWith("outro") ? "outro" : escolhido;
}

export function rotuloDoSetor(ctx: ContextoConversa): string {
  const setor = setorDe(ctx);
  const cru = setorCru(ctx);
  const descricao = ctx.respostas["empresa.setor_outro"] ?? (cru.startsWith("outro:") ? cru.slice("outro:".length) : "");
  if (setor === "outro") return descricao.trim() || "o seu setor";
  return BUSINESS_SECTORS.find((s) => s.value === setor)?.label.toLowerCase() ?? "o seu setor";
}

/** Jeitos de dizer cada setor: a pessoa escreve "clínica" e cai em Saúde. */
const PALAVRAS_DO_SETOR: Record<string, string[]> = {
  imobiliario: ["imobiliaria", "imoveis", "imovel", "corretor", "corretora de imoveis", "construtora", "incorporadora", "aluguel", "locacao", "apartamentos", "casas", "terrenos", "lotes", "loteamento"],
  saude: ["saude", "clinica", "consultorio", "medico", "medica", "dentista", "odontologia", "odontologica", "fisioterapia", "psicologia", "psicologo", "psicologa", "hospital", "laboratorio", "nutricionista", "nutricao", "farmacia", "plano de saude", "terapia", "exames", "oftalmologia", "dermatologia", "pediatria", "veterinaria", "veterinario"],
  educacao: ["educacao", "escola", "curso", "cursos", "faculdade", "universidade", "ensino", "aulas", "professor", "professora", "treinamento", "treinamentos", "mentoria", "idiomas", "ingles", "concurso", "concursos", "ead", "colegio", "creche", "pos graduacao", "capacitacao"],
  varejo: ["varejo", "loja", "lojas", "comercio", "e-commerce", "ecommerce", "loja virtual", "loja online", "roupas", "moda", "calcados", "moveis", "eletronicos", "mercado", "supermercado", "atacado", "papelaria", "boutique", "otica", "joalheria", "perfumaria", "vendo produtos"],
  servicos: ["servicos", "servico", "agencia", "consultoria", "contabilidade", "contador", "contadora", "marketing", "limpeza", "manutencao", "reformas", "reforma", "arquitetura", "engenharia", "eventos", "fotografia", "fotografo", "assessoria", "logistica", "transporte", "seguranca", "recrutamento", "rh", "design", "obras", "instalacao", "energia solar", "oficina", "mecanica", "lavanderia", "dedetizacao"],
  tecnologia: ["tecnologia", "software", "saas", "startup", "app", "aplicativo", "sistema", "sistemas", "ti", "desenvolvimento", "programacao", "automacao", "inteligencia artificial", "ia", "dados", "nuvem", "cloud", "tech", "informatica", "plataforma"],
  juridico: ["juridico", "juridica", "advocacia", "advogado", "advogada", "advogados", "escritorio de advocacia", "direito", "cartorio", "despachante", "assessoria juridica"],
  financeiro: ["financeiro", "financeira", "financas", "credito", "emprestimo", "emprestimos", "financiamento", "seguros", "seguro", "corretora de seguros", "investimentos", "investimento", "banco", "fintech", "consorcio", "cobranca", "cartao", "previdencia", "planejamento financeiro"],
  alimentacao: ["alimentacao", "restaurante", "lanchonete", "pizzaria", "hamburgueria", "padaria", "confeitaria", "doces", "bolos", "marmita", "marmitas", "buffet", "delivery", "bar", "cafeteria", "cafe", "acai", "sorveteria", "comida", "cozinha", "alimentos", "bebidas", "cervejaria", "food truck"],
  beleza: ["beleza", "estetica", "clinica de estetica", "salao", "salao de beleza", "cabeleireiro", "cabeleireira", "barbearia", "barbeiro", "manicure", "maquiagem", "spa", "cosmeticos", "depilacao", "sobrancelha", "cilios", "nail", "lash", "micropigmentacao", "massagem"],
  outro: ["outro", "outra", "nenhum desses", "nenhuma dessas", "nao esta na lista"],
};

export const OPCOES_DE_SETOR: Opcao[] = BUSINESS_SECTORS.map((s) => ({ valor: s.value, rotulo: s.label, palavras: PALAVRAS_DO_SETOR[s.value] ?? [] }));

export const PALAVRAS_DO_TOM: Record<string, string[]> = {
  profissional: ["profissional", "formal", "seria", "serio", "corporativo", "corporativa", "sobrio", "sobria", "reuniao", "proposta", "educado", "educada", "polido", "cerimonioso", "respeitoso", "senhor", "senhora", "bem formal", "mais formal"],
  consultivo: ["consultivo", "consultiva", "consultor", "consultora", "orientar", "entender", "me conta mais", "ajudar melhor", "escuta", "diagnostico", "perguntar", "entender a necessidade", "consultoria", "tirar duvidas"],
  amigavel: ["amigavel", "amiga", "amigo", "simpatica", "simpatico", "acolhedora", "acolhedor", "calorosa", "caloroso", "proxima", "proximo", "gentil", "que bom falar", "carinhosa", "carinhoso", "leve", "atenciosa", "atencioso", "cordial", "humano", "humana", "com emoji", "emojis"],
  tecnico: ["tecnico", "tecnica", "objetivo", "objetiva", "direto", "direta", "preciso", "precisa", "sla", "especificacao", "detalhado", "dados", "direto ao ponto", "sem rodeio", "sem rodeios", "especialista"],
  descontraido: ["descontraido", "descontraida", "descontraidos", "informal", "informais", "divertido", "divertida", "brincalhao", "brincalhona", "jovem", "casual", "relax", "bora resolver", "e ai", "zoeira", "despojado", "despojada", "giria", "girias", "de boa", "brincadeira", "brinca", "brincamos", "brincar", "bem humorado", "bem-humorado", "humor", "descolado", "descolada", "leve"],
};

/** "Bem-vindo de volta, Ana! Paramos em “Atendente”; …": o nome do marco, que é o que a pessoa viu; o do banco só na falta. */
function bemVindoDeVolta(ctx: ContextoConversa, quem: string): string {
  const retomar = etapaDeRetomada(ctx.concluidas);
  const etapa = BLOCOS.find((b) => b.etapas.includes(retomar))?.rotulo ?? SETUP_STEPS.find((s) => s.key === retomar)?.label ?? "onde paramos";
  return `Bem-vindo de volta${quem}! Paramos em “${etapa}”; vamos continuar de lá.`;
}

/** O turno entra nesta visita: é da parte dela (ou das duas) e o `quando` vale. */
export function turnoVale(t: Turno, ctx: ContextoConversa): boolean {
  return (!t.parte || t.parte === ctx.parte) && (!t.quando || t.quando(ctx));
}

export const TURNOS: Turno[] = [
  // A abertura não espera resposta: o oi já emenda na primeira pergunta.
  // Fechar a tela é o "deixar para depois".
  {
    id: "inicio", etapa: "voce", tipo: "fala",
    fala: (ctx) => {
      const quem = nome(ctx) ? `, ${nome(ctx)}` : "";
      // Pelo "Voltar" da barra: a parte já está fechada, e a conversa mostra o que guardou.
      if (ctx.revisao) {
        return ctx.parte === "atendente" ? `Claro${quem}. Vamos rever a sua atendente.` : `Claro${quem}. Vamos rever o seu negócio.`;
      }
      // Na visita da atendente: a reabertura diz onde paramos; vindo dos dados,
      // na mesma visita, só a volta.
      if (ctx.parte === "atendente") return ctx.retomada ? bemVindoDeVolta(ctx, quem) : `Voltei${quem}. Falta pouco.`;
      // Retomada é só pelo negócio: os dados, o canal e os extras (voz,
      // e-mail, kit) não contam. Conta antiga que já tinha passado pelo canal
      // (`completed_steps=["canal"]`, `current_step="voz"`) ouve o oi.
      if (negocioComecado(ctx.concluidas)) return bemVindoDeVolta(ctx, quem);
      const de = nomeDaEmpresa(ctx) ? ` da ${nomeDaEmpresa(ctx)}` : "";
      return `Oi${quem}! Vou deixar o Flow CRM${de} pronto com você. São poucas perguntas, e você pode responder do seu jeito.`;
    },
  },

  // Só quando o cadastro não trouxe: o nome de quem fala e o da empresa.
  {
    id: "voce.nome", etapa: "voce", tipo: "texto", parte: "negocio", campo: "perfil.full_name", obrigatorio: true, max: 120, testid: "setup-voce-nome",
    quando: (ctx) => !nome(ctx),
    fala: () => "Primeiro, como devo te chamar?",
    exemplo: () => "Seu nome",
    reacao: (r) => `Prazer, ${primeiroNome(r)}!`,
  },

  // 1ª pergunta: o negócio, numa resposta só. A ação entende (nome, setor,
  // modelo, o que vende, para quem, problema, tom) e grava tudo. Na revisão, ela
  // mostra o resumo guardado para a pessoa manter ou editar.
  {
    id: "negocio.acao", etapa: "empresa", tipo: "acao", acao: "negocio", parte: "negocio",
    quando: (ctx) => !!ctx.revisao || !etapaFechada(ctx.concluidas, "publico"), fala: () => [],
  },

  // A passagem para a tela do CRM planejado: a 1ª visita termina aqui. Da
  // revisão, a conversa volta para onde a pessoa estava, que pode não ser o CRM.
  {
    id: "negocio.fim", etapa: "publico", tipo: "fala", parte: "negocio", quando: (ctx) => !ctx.revisao,
    fala: () => "Agora quero entender para que você vai usar o CRM, para montar tudo do seu jeito.",
  },

  // 2ª pergunta: a atendente, escrita a partir do que foi contado, aprovada
  // (ou ajustada) em texto livre. O nome dela também se muda ali.
  // Na revisão, ela abre a atendente guardada para a pessoa manter ou ajustar.
  {
    id: "ia.acao", etapa: "ia", tipo: "acao", acao: "atendente", parte: "atendente",
    quando: (ctx) => !!ctx.revisao || !etapaFechada(ctx.concluidas, "ia"), fala: () => [],
  },

  // Funil: aplicado sozinho pelo setor; a plataforma conta e diz onde ajustar.
  // Aprovar o modelo do CRM já fecha a etapa: só roda para quem seguiu sem guardar.
  { id: "pipeline.acao", etapa: "pipeline", tipo: "acao", acao: "funil", parte: "atendente", quando: (ctx) => !etapaFechada(ctx.concluidas, "pipeline"), fala: () => [] },

  // Uma última pergunta, depois do funil: a empresa usa um sistema para cadastrar
  // clientes, produtos ou pedidos? Todo mundo ouve, também quem trouxe os dados:
  // quando eles já vêm de um sistema ou CRM conhecido (`sistemaDeOrigem`), a
  // pergunta é "além do X", e os exemplos não citam o X. Quem usa ganha, depois do
  // tour, o convite do canto para a conversa "Conectar meu sistema"
  // (/integracoes/conectar). A resposta vai para a tabela ferramentas_da_empresa,
  // com o localStorage como reserva enquanto a migration não chega
  // (src/lib/ferramentaExterna.ts, que diz qual linha ela reabre). Responder o
  // próprio X não guarda nada: ele já está ligado, e a conversa diz isso.
  {
    id: "sistema.pergunta", etapa: "pipeline", tipo: "texto", parte: "atendente", max: 120, testid: "setup-sistema",
    fala: (ctx) => {
      const origem = ctx.sistemaDeOrigem?.trim();
      // Na revisão, a pergunta é opcional como sempre: Enter mantém a resposta de antes.
      if (ctx.revisao) {
        return origem
          ? `E o sistema: além d${comArtigo(origem)}, você usa algum para cadastrar produtos ou pedidos? Se nada mudou, é só apertar Enter.`
          : "E o sistema: você usa algum para cadastrar clientes, produtos ou pedidos? Se nada mudou, é só apertar Enter.";
      }
      return origem
        ? `Uma última pergunta: além d${comArtigo(origem)}, você usa algum sistema para cadastrar produtos ou pedidos? Por exemplo, ${exemplosDeSistema(origem)}.`
        : "Uma última pergunta: você usa algum sistema para cadastrar clientes, produtos ou pedidos? Por exemplo, Bling, Omie ou Tiny.";
    },
    // Na revisão, Enter mantém a resposta de antes (o campo diz isso no lugar de "Enter para pular").
    exemplo: (ctx) => (ctx.revisao ? "Ex.: sim, o Bling  ·  Enter mantém a resposta" : "Ex.: sim, o Bling. Ou: não usamos"),
    proximo: (_ctx, r) => {
      const f = interpretarFerramenta(r);
      return f.usa && !f.nome ? "sistema.nome" : "fim";
    },
    // "Sim" sem nome ainda não guarda nada: o nome vem na pergunta seguinte, e a
    // resposta é gravada lá, de uma vez. Gravado aqui, o "sim" reabriria o convite
    // antes de se saber que o sistema respondido já está conectado.
    guardarLocal: (r, ctx) => {
      const f = interpretarFerramenta(r);
      if (f.usa && !f.nome) return;
      guardarSistema(f, ctx);
    },
    reacao: (r, ctx) => {
      const f = interpretarFerramenta(r);
      if (f.usa && f.nome) return reacaoAoSistema(f.nome, ctx);
      if (f.usa) return undefined; // a próxima pergunta já pergunta o nome
      return "Combinado. Se um dia precisar, as integrações ficam em Configurações.";
    },
  },
  {
    id: "sistema.nome", etapa: "pipeline", tipo: "texto", parte: "atendente", max: 60, testid: "setup-sistema-nome", pular: "Fica para depois",
    // Só depois de um "usa" sem nome (o `proximo` da anterior manda para cá).
    quando: (ctx) => {
      const r = ctx.respostas["sistema.pergunta"];
      if (r === undefined) return false;
      const f = interpretarFerramenta(r);
      return f.usa === true && !f.nome;
    },
    fala: () => "Qual é o nome dele?",
    exemplo: () => "Ex.: Bling, Omie, RD Station",
    guardarLocal: (r, ctx) => { if (r.trim()) guardarSistema({ usa: true, nome: r.trim() }, ctx); },
    // "Fica para depois": usa um sistema, sem nome. É a resposta inteira, guardada agora.
    aoPular: (ctx) => { guardarFerramenta(idDaOrg(ctx), { usa: true, nome: null }); },
    reacao: (r, ctx) => reacaoAoSistema(r.trim(), ctx),
  },

  // A conversa termina aqui: o canal vem em seguida, ou o preparo, se o canal
  // já estiver fechado (conta antiga, ou Refazer depois de conectar). A chave
  // de IA não entra: ela só é oferecida na hora da atendente, se a IA falhar.
  {
    id: "fim", etapa: "pipeline", tipo: "fala", parte: "atendente",
    fala: (ctx) => {
      const canalFechado = etapaFechada(ctx.concluidas, "canal");
      if (ctx.revisao) return canalFechado ? "Pronto. Vou preparar tudo agora." : "Pronto. Agora voltamos ao canal.";
      return canalFechado
        ? "Pronto, aprendi o essencial. Vou preparar tudo agora."
        : "Pronto, aprendi o essencial. Agora falta o canal por onde os clientes vão falar com a atendente.";
    },
  },
];

export function turno(id: string): Turno {
  const t = TURNOS.find((x) => x.id === id);
  if (!t) throw new Error(`Turno desconhecido: ${id}`);
  return t;
}

/** Primeiro turno de uma etapa (a abertura "inicio" não conta). */
export function primeiroTurnoDaEtapa(etapa: SetupStepKey): Turno | undefined {
  return TURNOS.find((t) => t.etapa === etapa && t.id !== "inicio");
}

/**
 * Próximo turno depois de responder `idAtual`. Respeita o desvio do turno
 * (`proximo`) e pula os que não valem no contexto (`quando`). `ctx.respostas`
 * já precisa trazer a resposta recém-dada.
 */
export function proximoTurno(idAtual: string, ctx: ContextoConversa, resposta: string): Turno | null {
  const atual = turno(idAtual);
  const alvo = atual.proximo?.(ctx, resposta);
  let i = alvo ? TURNOS.findIndex((t) => t.id === alvo) : TURNOS.findIndex((t) => t.id === idAtual) + 1;
  if (i < 0) i = TURNOS.findIndex((t) => t.id === idAtual) + 1;
  for (; i < TURNOS.length; i++) {
    const t = TURNOS[i];
    if (t.id === "inicio") continue;
    if (turnoVale(t, ctx)) return t;
  }
  return null;
}

/** Primeiro turno da próxima etapa (quem pula uma etapa inteira cai aqui). */
export function inicioDaProximaEtapa(etapa: SetupStepKey, ctx: ContextoConversa): Turno | null {
  const i = SETUP_STEPS.findIndex((s) => s.key === etapa);
  for (let k = i + 1; k < SETUP_STEPS.length; k++) {
    const t = TURNOS.find((x) => x.etapa === SETUP_STEPS[k].key && x.id !== "inicio" && turnoVale(x, ctx));
    if (t) return t;
  }
  return null;
}

/**
 * O que a pessoa digitou numa pergunta de escolha → o valor a gravar.
 * Opção reconhecida devolve o valor dela; sem opção, vale o `livre` do turno
 * (o setor aceita qualquer texto); senão null, e a conversa pergunta de novo.
 */
export function interpretarResposta(t: Turno, texto: string, ctx: ContextoConversa): { valor: string; opcao?: Opcao } | null {
  if (t.tipo !== "escolha") return { valor: texto };
  const opcoes = t.opcoes?.(ctx) ?? [];
  const opcao = interpretarEscolha(texto, opcoes);
  if (opcao) return { valor: opcao.valor, opcao };
  if (t.livre && texto.trim()) return { valor: t.livre(texto) };
  return null;
}

/** Valor com que a pergunta abre: a resposta desta sessão, senão o que está no banco. */
export function valorInicial(t: Turno, ctx: ContextoConversa): string {
  const desta = ctx.respostas[t.id];
  if (desta !== undefined) return t.tipo === "escolha" ? rotuloDoValor(t, desta, ctx) : desta;
  if (t.campo) {
    const [alvo, coluna] = t.campo.split(".");
    const fonte = alvo === "perfil" ? (ctx.perfil as Record<string, unknown> | null) : ctx.org;
    const v = fonte?.[coluna];
    if (typeof v === "string" && v) return t.tipo === "escolha" ? rotuloDoValor(t, v, ctx) : v;
  }
  return "";
}

/** O rótulo da opção que tem este valor (ou o próprio valor, se não houver opção). */
function rotuloDoValor(t: Turno, valor: string, ctx: ContextoConversa): string {
  if (!valor) return "";
  const o = t.opcoes?.(ctx).find((x) => x.valor === valor);
  return o ? o.rotulo.replace(/^“|”$/g, "") : valor;
}

/** O que gravar com a resposta: patch na organização ou no perfil, ou nada. */
export function patchDaResposta(t: Turno, valor: string, ctx: ContextoConversa): { alvo: "org" | "perfil"; patch: Record<string, unknown> } | null {
  if (t.gravar) return { alvo: "org", patch: t.gravar(valor, ctx) };
  if (!t.campo) return null;
  const [alvo, coluna] = t.campo.split(".");
  return { alvo: alvo === "perfil" ? "perfil" : "org", patch: { [coluna]: valor.trim() || null } };
}

/** Como a resposta aparece no balão da pessoa: o rótulo da opção, ou o que ela escreveu. */
export function resumoDaResposta(t: Turno, valor: string, ctx: ContextoConversa, digitado?: string): string {
  if (t.tipo === "escolha") {
    const o = t.opcoes?.(ctx).find((x) => x.valor === valor);
    if (o) return o.rotulo;
    return digitado ?? (valor.startsWith("outro:") ? valor.slice("outro:".length) : valor);
  }
  return valor;
}

/** A etapa está concluída ou pulada (em qualquer ordem que isso tenha acontecido). */
export function etapaFechada(concluidas: string[], etapa: SetupStepKey): boolean {
  return concluidas.includes(etapa) || concluidas.includes(`${SKIPPED_PREFIX}${etapa}`);
}

/** As etapas de `setup_progress` que a conversa fecha, na ordem dela. */
export const ETAPAS_DA_CONVERSA = ["voce", "empresa", "publico", "ia", "pipeline"] as const satisfies readonly SetupStepKey[];

/** As etapas que a parte do negócio fecha: a 1ª visita da conversa. */
export const ETAPAS_DO_NEGOCIO = ["voce", "empresa", "publico"] as const satisfies readonly SetupStepKey[];

/** A parte do negócio já fechada (feita ou pulada): o onboarding segue para o CRM planejado. */
export function negocioFechado(feitos: string[] | null | undefined): boolean {
  const lista = feitos ?? [];
  return ETAPAS_DO_NEGOCIO.every((e) => etapaFechada(lista, e));
}

/** Alguma etapa do negócio já fechada: a conversa foi começada. */
export function negocioComecado(feitos: string[] | null | undefined): boolean {
  const lista = feitos ?? [];
  return ETAPAS_DO_NEGOCIO.some((e) => etapaFechada(lista, e));
}

/** Toda a conversa já fechada (feita ou pulada). */
export function conversaFechada(feitos: string[] | null | undefined): boolean {
  const lista = feitos ?? [];
  return ETAPAS_DA_CONVERSA.every((e) => etapaFechada(lista, e));
}

/** Alguma etapa da conversa já fechada: a conversa foi começada. */
export function conversaComecada(feitos: string[] | null | undefined): boolean {
  const lista = feitos ?? [];
  return ETAPAS_DA_CONVERSA.some((e) => etapaFechada(lista, e));
}

/**
 * Onde a conversa recomeça: a primeira etapa dela ainda aberta. Não lê o
 * `current_step` do banco, que depois do canal aponta para "voz" (a próxima da
 * lista antiga) e não diz nada sobre a conversa.
 */
export function etapaDeRetomada(feitos: string[] | null | undefined): SetupStepKey {
  const lista = feitos ?? [];
  return ETAPAS_DA_CONVERSA.find((e) => !etapaFechada(lista, e)) ?? "pipeline";
}

/**
 * Os marcos da conversa, com o nome que a pessoa reconhece: é com eles que a
 * retomada diz onde paramos. O canal não entra (é uma tela, depois da conversa), nem
 * voz, e-mail e kit (ficam em Configurações).
 */
export const BLOCOS: { rotulo: string; etapas: SetupStepKey[] }[] = [
  { rotulo: "Seu negócio", etapas: ["voce", "empresa", "publico"] },
  { rotulo: "Atendente", etapas: ["ia"] },
  { rotulo: "Funil", etapas: ["pipeline"] },
];
