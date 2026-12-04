/**
 * O CRM planejado: para que a empresa usa o CRM e o modelo que sai disso.
 *
 * A pessoa marca um ou mais objetivos (e qual é o principal). Deles sai, por
 * regra e sem IA, o modelo: as áreas do menu na ordem e a tela que abre
 * primeiro. Ela vê a prévia, ajusta (liga e desliga áreas) e aprova; o
 * aprovado fica em `organizations.crm_model`.
 *
 * O funil não mora aqui: fica nas tabelas do funil, e a prévia só o mostra e,
 * na empresa sem negócios, deixa mexer nas etapas antes de aplicar.
 *
 * Este arquivo é puro (sem React e sem banco). O que vem do banco passa por
 * `lerModelo`, que nunca lança: JSON que não reconhece vira "sem modelo", e a
 * plataforma segue com o menu de sempre.
 */

export type ObjetivoId = "vender" | "atender" | "produtos" | "numeros";

/**
 * As áreas que um modelo pode ter, na ordem do menu de sempre. São os ids de
 * `src/components/casca/areas.ts`, menos o rodapé (Configurações e Ajuda, que
 * aparecem sempre). Um teste da casca confere que as duas listas batem. A área
 * que saiu do menu (a antiga "lead-scoring") fica de fora: o modelo gravado com
 * ela passa por `lerModelo`, que ignora o id.
 */
export const AREAS_DO_MODELO = [
  "dashboard",
  "negocios",
  "contatos",
  "empresas",
  "tarefas",
  "agenda",
  "produtos",
  "whatsapp",
  "email",
  "voz",
  "metas",
] as const;

export type AreaDoModelo = (typeof AREAS_DO_MODELO)[number];

/**
 * A área que todo modelo tem, sempre em primeiro e sem como desligar: o
 * Dashboard. A tela que abre primeiro continua a do modelo.
 */
export const AREA_FIXA = "dashboard" as const satisfies AreaDoModelo;

/** As áreas com o Dashboard em primeiro, uma vez só; o resto fica na ordem em que veio. */
function comAFixaNaFrente(areas: readonly AreaDoModelo[]): AreaDoModelo[] {
  return [AREA_FIXA, ...areas.filter((a) => a !== AREA_FIXA)];
}

export interface Objetivo {
  id: ObjetivoId;
  /** O nome da opção na tela. */
  titulo: string;
  /** Uma linha sobre o que a opção quer dizer. */
  frase: string;
  /** A tela que abre primeiro quando este é o objetivo principal. */
  abreEm: AreaDoModelo;
  /**
   * As áreas que este objetivo põe no menu, na ordem. A primeira é a `abreEm`.
   * O Dashboard entra em todo modelo (`AREA_FIXA`), esteja aqui ou não.
   */
  areas: readonly AreaDoModelo[];
}

/** Os objetivos, na ordem em que aparecem na tela. */
export const OBJETIVOS: readonly Objetivo[] = [
  {
    id: "vender",
    titulo: "Prospectar e vender",
    frase: "Acompanhar cada lead e cada negócio até fechar.",
    abreEm: "negocios",
    areas: ["negocios", "contatos", "empresas", "tarefas", "whatsapp", "dashboard"],
  },
  {
    id: "atender",
    titulo: "Atender clientes com a IA",
    frase: "A atendente responde no WhatsApp e chama uma pessoa quando precisa.",
    abreEm: "whatsapp",
    areas: ["whatsapp", "contatos", "tarefas", "agenda", "dashboard"],
  },
  {
    id: "produtos",
    titulo: "Produtos, preços e estoque",
    frase: "Ver e responder o que tem e quanto custa. O controle continua no seu sistema.",
    abreEm: "produtos",
    areas: ["produtos", "contatos", "negocios", "whatsapp"],
  },
  {
    id: "numeros",
    titulo: "Acompanhar números para decidir",
    frase: "Metas, resultados e de onde vêm os clientes.",
    abreEm: "dashboard",
    areas: ["dashboard", "metas", "negocios", "contatos"],
  },
];

/** O objetivo de um id (os ids vêm da lista, então sempre existe). */
export function objetivoDe(id: ObjetivoId): Objetivo {
  return OBJETIVOS.find((o) => o.id === id)!;
}

/**
 * O modelo aprovado, como fica gravado em `organizations.crm_model`. É `type`, e
 * não `interface`, para caber no `Json` dos tipos gerados do banco na gravação.
 */
export type ModeloDoCRM = {
  versao: 1;
  /** Os objetivos marcados, na ordem da lista. Pelo menos um. */
  objetivos: ObjetivoId[];
  /** O objetivo principal: decide a tela que abre primeiro e a ordem do menu. */
  principal: ObjetivoId;
  /** O que a pessoa escreveu no campo livre ("" quando não escreveu). */
  texto_livre: string;
  /** As áreas do menu, na ordem. As outras ficam no grupo "Mais". O Dashboard em primeiro; pode ser só ele. */
  areas: AreaDoModelo[];
  /** A tela que abre primeiro. É uma das `areas`. */
  abre_em: AreaDoModelo;
  /** Quando foi aprovado (ISO). */
  aprovado_em: string;
  /** Quem aprovou (id do usuário), quando se sabe. */
  aprovado_por: string | null;
};

/** O modelo enquanto a pessoa ainda escolhe e ajusta: tudo, menos quem e quando aprovou. */
export type RascunhoDoModelo = Pick<ModeloDoCRM, "objetivos" | "principal" | "texto_livre" | "areas" | "abre_em">;

/** O menu de um modelo: as áreas na ordem e a tela que abre primeiro. */
export type MenuDoModelo = Pick<ModeloDoCRM, "areas" | "abre_em">;

export const MAX_TEXTO_LIVRE = 500;

const ehObjetivo = (valor: unknown): valor is ObjetivoId => OBJETIVOS.some((o) => o.id === valor);
const ehArea = (valor: unknown): valor is AreaDoModelo => (AREAS_DO_MODELO as readonly unknown[]).includes(valor);

/** Os objetivos marcados, sem repetir e na ordem da lista (não na ordem do clique). */
export function ordenarObjetivos(ids: readonly ObjetivoId[]): ObjetivoId[] {
  return OBJETIVOS.filter((o) => ids.includes(o.id)).map((o) => o.id);
}

/**
 * O principal que vale: o pedido, se estiver entre os marcados; senão o
 * primeiro marcado. Sem nenhum marcado, null.
 */
export function principalValido(
  objetivos: readonly ObjetivoId[],
  principal: ObjetivoId | null | undefined,
): ObjetivoId | null {
  const marcados = ordenarObjetivos(objetivos);
  if (principal && marcados.includes(principal)) return principal;
  return marcados[0] ?? null;
}

/**
 * O menu que sai dos objetivos: o Dashboard, as áreas do principal, na ordem
 * dele, e depois as que os outros objetivos somam (na ordem da lista de
 * objetivos). A tela que abre primeiro é a do principal.
 */
export function montarModelo(objetivos: readonly ObjetivoId[], principal: ObjetivoId): MenuDoModelo {
  const ordem = [principal, ...ordenarObjetivos(objetivos).filter((id) => id !== principal)];
  const areas: AreaDoModelo[] = [AREA_FIXA];
  for (const id of ordem) {
    for (const area of objetivoDe(id).areas) {
      if (!areas.includes(area)) areas.push(area);
    }
  }
  return { areas, abre_em: objetivoDe(principal).abreEm };
}

/**
 * Liga ou desliga uma área do menu, sem mudar a ordem à mão: o resultado
 * depende só de quais áreas ficam ligadas, não da ordem dos cliques.
 *
 * `montado` é o menu de referência (o que as regras dão para os objetivos). As
 * áreas dele ficam na ordem dele; as que ele não tem vão depois, na ordem do
 * menu de sempre. A tela que abre primeiro é a dele enquanto estiver ligada;
 * sem ela, a primeira do menu (o Dashboard). Assim, desligar e religar uma área
 * devolve o menu ao que era. Sem `montado`, a referência é o próprio menu:
 * ligar põe a área no fim.
 *
 * O Dashboard não desliga e fica sempre em primeiro (`AREA_FIXA`). Por isso o
 * menu nunca fica vazio: no mínimo, sobra o Dashboard.
 */
export function alternarArea(
  modelo: MenuDoModelo,
  area: AreaDoModelo,
  ligada: boolean,
  montado: MenuDoModelo = modelo,
): MenuDoModelo {
  if (!ligada && area === AREA_FIXA) return modelo;
  const tem = modelo.areas.includes(area);
  if (ligada === tem) return modelo;
  const ligadas = ligada ? [...modelo.areas, area] : modelo.areas.filter((a) => a !== area);
  // O mínimo se mede com o Dashboard já na frente: ["whatsapp"] pode virar ["dashboard"].
  const areas = comAFixaNaFrente([
    ...montado.areas.filter((a) => ligadas.includes(a)),
    ...AREAS_DO_MODELO.filter((a) => ligadas.includes(a) && !montado.areas.includes(a)),
  ]);
  return { areas, abre_em: areas.includes(montado.abre_em) ? montado.abre_em : areas[0] };
}

/**
 * As áreas que ficam no grupo "Mais": as que o modelo não tem, na ordem do menu
 * de sempre. Nunca o Dashboard, que está em todo modelo.
 */
export function areasDoMais(areas: readonly AreaDoModelo[]): AreaDoModelo[] {
  return AREAS_DO_MODELO.filter((a) => a !== AREA_FIXA && !areas.includes(a));
}

function semRepetir<T>(lista: readonly T[]): T[] {
  return lista.filter((item, i) => lista.indexOf(item) === i);
}

/**
 * O texto como o banco aceita: o jsonb recusa o caractere nulo e a metade de um
 * par (o que sobra de um emoji cortado no limite). Sem regex com lookbehind,
 * que navegador antigo não lê.
 */
function textoQueOBancoAceita(texto: string): string {
  let saida = "";
  for (let i = 0; i < texto.length; i++) {
    const codigo = texto.charCodeAt(i);
    if (codigo === 0) continue;
    if (codigo >= 0xd800 && codigo <= 0xdbff) {
      const seguinte = texto.charCodeAt(i + 1);
      if (seguinte >= 0xdc00 && seguinte <= 0xdfff) {
        saida += texto[i] + texto[i + 1];
        i++;
      }
      continue;
    }
    if (codigo >= 0xdc00 && codigo <= 0xdfff) continue;
    saida += texto[i];
  }
  return saida;
}

/** O campo livre: sem espaço nas pontas, até o limite, e só com o que o banco aceita. */
export function limparTextoLivre(texto: string): string {
  return textoQueOBancoAceita(texto.trim().slice(0, MAX_TEXTO_LIVRE)).trim();
}

/**
 * O modelo gravado, conferido. Devolve null (sem modelo) quando o valor não é
 * um modelo desta versão, não tem objetivo válido ou não tem área válida; ids
 * que esta versão não conhece são ignorados. O Dashboard passa para o primeiro
 * lugar (e entra, no modelo gravado antes de ele ser fixo). Nunca lança.
 */
export function lerModelo(valor: unknown): ModeloDoCRM | null {
  try {
    return conferirModelo(valor);
  } catch {
    // Um valor que nem se deixa ler (o que vem do banco é JSON, mas a promessa é para qualquer entrada).
    return null;
  }
}

function conferirModelo(valor: unknown): ModeloDoCRM | null {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return null;
  const cru = valor as Record<string, unknown>;
  if (cru.versao !== 1) return null;

  const objetivos = ordenarObjetivos(Array.isArray(cru.objetivos) ? cru.objetivos.filter(ehObjetivo) : []);
  const validas = semRepetir(Array.isArray(cru.areas) ? cru.areas.filter(ehArea) : []);
  // Sem nenhuma área válida não é modelo: o Dashboard sozinho não salva um valor estragado.
  if (objetivos.length === 0 || validas.length === 0) return null;
  const areas = comAFixaNaFrente(validas);

  const principal = principalValido(objetivos, ehObjetivo(cru.principal) ? cru.principal : null)!;
  const abreEm = ehArea(cru.abre_em) && areas.includes(cru.abre_em) ? cru.abre_em : areas[0];
  const texto = typeof cru.texto_livre === "string" ? limparTextoLivre(cru.texto_livre) : "";

  return {
    versao: 1,
    objetivos,
    principal,
    texto_livre: texto,
    areas,
    abre_em: abreEm,
    aprovado_em: typeof cru.aprovado_em === "string" ? cru.aprovado_em : "",
    aprovado_por: typeof cru.aprovado_por === "string" && cru.aprovado_por ? cru.aprovado_por : null,
  };
}

/**
 * O rascunho aprovado vira o modelo a gravar, passando pela mesma conferência
 * da leitura. Lança só se o rascunho não tiver objetivo ou área (a tela não
 * deixa chegar aqui assim).
 */
export function fecharModelo(rascunho: RascunhoDoModelo, quem: string | null, agora: Date = new Date()): ModeloDoCRM {
  const modelo = lerModelo({ ...rascunho, versao: 1, aprovado_em: agora.toISOString(), aprovado_por: quem });
  if (!modelo) throw new Error("O modelo precisa de pelo menos um objetivo e uma área.");
  return modelo;
}

/* ---------- o funil na prévia ---------- */

export const MIN_ETAPAS = 2;
export const MAX_ETAPAS = 12;
export const MAX_NOME_DA_ETAPA = 40;

export const ERRO_ETAPA_SEM_NOME = "Dê um nome a cada etapa.";
export const ERRO_ETAPA_LONGA = `O nome da etapa vai até ${MAX_NOME_DA_ETAPA} letras.`;
export const ERRO_POUCAS_ETAPAS = `O funil precisa de pelo menos ${MIN_ETAPAS} etapas.`;
export const ERRO_MUITAS_ETAPAS = `O funil vai até ${MAX_ETAPAS} etapas.`;
export const erroEtapaRepetida = (nome: string) => `Duas etapas com o mesmo nome: ${nome}.`;

/** Por que o funil não se edita na prévia da empresa que já tem negócios. */
export const MOTIVO_FUNIL_COM_NEGOCIOS =
  "O funil fica como está, para não mexer nos seus negócios. As etapas se ajustam em Configurações › Funil.";
/** O mesmo, no painel de Configurações (lá o funil nunca se edita). */
export const MOTIVO_FUNIL_EM_CONFIGURACOES = "As etapas do funil se ajustam em Configurações › Funil.";
/** O aviso da prévia: os dados que trazem etapas próprias trocam o funil, com confirmação. */
export const AVISO_FUNIL_DOS_DADOS =
  "Se os seus dados trouxerem etapas próprias, o funil passa a ser o deles. Eu mostro antes de trocar.";

/** Os nomes das etapas sem espaço sobrando (nas pontas e no meio). */
export function limparEtapas(etapas: readonly string[]): string[] {
  return etapas.map((nome) => nome.replace(/\s+/g, " ").trim());
}

/** O que impede de aplicar estas etapas, já em texto para a pessoa; null quando está tudo certo. */
export function problemaNasEtapas(etapas: readonly string[]): string | null {
  const limpas = limparEtapas(etapas);
  if (limpas.some((nome) => !nome)) return ERRO_ETAPA_SEM_NOME;
  if (limpas.some((nome) => nome.length > MAX_NOME_DA_ETAPA)) return ERRO_ETAPA_LONGA;
  const vistas = new Set<string>();
  for (const nome of limpas) {
    const chave = nome.toLocaleLowerCase("pt-BR");
    if (vistas.has(chave)) return erroEtapaRepetida(nome);
    vistas.add(chave);
  }
  if (limpas.length < MIN_ETAPAS) return ERRO_POUCAS_ETAPAS;
  if (limpas.length > MAX_ETAPAS) return ERRO_MUITAS_ETAPAS;
  return null;
}

/** As duas listas têm as mesmas etapas, na mesma ordem (espaço sobrando não conta). */
export function mesmasEtapas(a: readonly string[], b: readonly string[]): boolean {
  const x = limparEtapas(a);
  const y = limparEtapas(b);
  return x.length === y.length && x.every((nome, i) => nome === y[i]);
}

/** O funil que a prévia mostra, e se a pessoa pode mexer nele ali. */
export interface FunilDaPrevia {
  etapas: string[];
  editavel: boolean;
  /** Por que não dá para mexer aqui (só quando `editavel` é falso). */
  motivo?: string;
}

/**
 * O funil da prévia do onboarding.
 *
 * - Empresa com negócios: o funil atual, sem edição (trocar etapa com negócio
 *   dentro é coisa de Configurações, com o de/para).
 * - Sem negócios e com o funil já tratado antes (um modelo guardado, a etapa do
 *   funil fechada ou um funil que veio com os dados): parte do funil atual.
 * - Sem negócios, na primeira vez: parte do funil do setor.
 */
export function funilDaPrevia(entrada: {
  etapasDoSetor: readonly string[];
  etapasAtuais: readonly string[];
  negocios: number;
  jaTratado: boolean;
}): FunilDaPrevia {
  const atuais = limparEtapas(entrada.etapasAtuais).filter(Boolean);
  const doSetor = [...entrada.etapasDoSetor];
  if (entrada.negocios > 0) {
    return { etapas: atuais.length ? atuais : doSetor, editavel: false, motivo: MOTIVO_FUNIL_COM_NEGOCIOS };
  }
  if (entrada.jaTratado && atuais.length > 0) return { etapas: atuais, editavel: true };
  return { etapas: doSetor, editavel: true };
}
