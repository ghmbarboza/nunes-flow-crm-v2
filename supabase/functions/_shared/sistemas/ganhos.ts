// Ganhos da conexão com o sistema da empresa (jornada "conectar o sistema").
//
// Lista FIXA e nossa: o que a IA passa a ver e a fazer quando o dono conecta o
// sistema dele. Nunca vem do modelo. O modelo, para um sistema fora do catálogo,
// só diz quais destas áreas e ações a documentação libera.
//
// Módulo puro (sem Deno, sem import): roda na edge function e no front
// (src/lib/sistemas.ts importa daqui).

export type AreaVer = "clientes" | "produtos" | "pedidos";
export type AcaoFazer = "lancar_venda" | "cadastrar_cliente";

export interface GanhoVer {
  area: AreaVer;
  /** Título do cartão. */
  titulo: string;
  /** Os dados que vêm do sistema, em português simples. */
  dados: string;
  /** Exemplo do que muda para o dono. */
  exemplo: string;
  /** false: ainda não sai na tela (entrega 2). */
  pronto: boolean;
  /** Vem marcado no cartão. */
  marcado: boolean;
}

export interface GanhoFazer {
  acao: AcaoFazer;
  /** Evento do CRM que dispara a ação na receita. */
  evento: "deal.won" | "contact.created";
  /** Título com {sistema} no lugar do nome do sistema. */
  titulo: string;
  /** Exemplo com {sistema} no lugar do nome do sistema (o doc não dá exemplo a toda ação). */
  exemplo?: string;
  pronto: boolean;
  /** Vem marcado no cartão: só a que trouxe o dono (lançar a venda). */
  marcado: boolean;
}

// Os textos são os do passo 3 no doc aprovado da jornada ("O que a IA ganha").
export const GANHOS_VER: readonly GanhoVer[] = [
  {
    area: "clientes",
    titulo: "Clientes",
    dados: "Nome, telefone, e-mail e cidade.",
    exemplo: "Quando um cliente chama no WhatsApp, a IA já sabe quem ele é.",
    pronto: true,
    marcado: true,
  },
  {
    area: "produtos",
    titulo: "Produtos e estoque",
    dados: "Quantidade disponível e preço.",
    exemplo: "A IA responde se tem o produto e quanto custa, sem você precisar olhar.",
    pronto: true,
    marcado: true,
  },
  {
    area: "pedidos",
    titulo: "Pedidos e vendas",
    dados: "O que foi vendido, quando e por quanto.",
    exemplo: "Todo dia de manhã, um resumo das vendas de ontem no seu WhatsApp.",
    pronto: false,
    marcado: false,
  },
];

export const GANHOS_FAZER: readonly GanhoFazer[] = [
  {
    acao: "lancar_venda",
    evento: "deal.won",
    titulo: "Lançar a venda no {sistema} quando você fecha um negócio",
    exemplo: "O cliente e o pedido aparecem lá sozinhos, sem digitar de novo.",
    pronto: true,
    marcado: true,
  },
  {
    acao: "cadastrar_cliente",
    evento: "contact.created",
    titulo: "Cadastrar no {sistema} os clientes novos que chegam pelo WhatsApp",
    pronto: true,
    marcado: false,
  },
];

/** Troca {sistema} pelo nome do sistema. */
export function comSistema(texto: string, sistema: string): string {
  return texto.split("{sistema}").join(sistema);
}

/** Evento do CRM de cada ação. */
export function eventoDaAcao(acao: AcaoFazer): "deal.won" | "contact.created" {
  const g = GANHOS_FAZER.find((x) => x.acao === acao);
  if (!g) throw new Error(`Ação desconhecida: ${acao}`);
  return g.evento;
}

interface ReceitaMinima {
  eventos?: Record<string, unknown[]>;
  leituras?: Partial<Record<string, unknown>>;
}

const ehObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** O evento tem ao menos um passo na receita. */
const temPassos = (receita: ReceitaMinima | null | undefined, evento: string) => {
  const passos = ehObj(receita?.eventos) ? receita!.eventos![evento] : undefined;
  return Array.isArray(passos) && passos.length > 0;
};

/**
 * Os eventos da receita para as ações liberadas (o `events` do destino).
 * Com a receita, descarta o evento que não tem passos nela (assinar
 * `deal.won` sem passos daria uma entrega "Não enviado" que parece venda).
 * Sem a receita (o pedido de correção à IA, que descreve o que a receita
 * ainda precisa cobrir), devolve os eventos de todas as ações.
 */
export function eventosLiberados(fazer: readonly AcaoFazer[], receita?: ReceitaMinima | null): string[] {
  const eventos = fazer.map(eventoDaAcao);
  return [...new Set(receita === undefined ? eventos : eventos.filter((e) => temPassos(receita, e)))];
}

/** Os campos do cliente que a tela cita, na ordem do texto aprovado ("Nome, telefone, e-mail e cidade."). */
const CAMPOS_CLIENTE: ReadonlyArray<[string, string]> = [["nome", "nome"], ["telefone", "telefone"], ["email", "e-mail"], ["cidade", "cidade"]];

function lista(partes: string[]): string {
  if (partes.length === 0) return "";
  const t = partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
  return `${t[0].toUpperCase()}${t.slice(1)}.`;
}

/**
 * Título, dados e exemplo do cartão de uma área, a partir dos campos que a
 * receita mapeia: a tela só promete o que a leitura traz. Clientes listam os
 * campos mapeados (sem documento e data, que a tela não cita). Produtos sem
 * estoque viram "Produtos" / "Preço de cada produto.". `temEstoque` vale
 * também para a área complementar `estoque`.
 */
export function textosDoGanhoVer(area: AreaVer, mapear: Readonly<Record<string, unknown>>, temEstoque = "estoque" in mapear): Pick<GanhoVer, "titulo" | "dados" | "exemplo"> {
  const padrao = GANHOS_VER.find((g) => g.area === area)!;
  if (area === "clientes") {
    const dados = lista(CAMPOS_CLIENTE.filter(([c]) => c in mapear).map(([, nome]) => nome));
    return { titulo: padrao.titulo, dados: dados || "Quem são os seus clientes.", exemplo: padrao.exemplo };
  }
  if (area === "produtos") {
    const temPreco = "preco" in mapear;
    if (temEstoque) return { titulo: padrao.titulo, dados: temPreco ? padrao.dados : "Quantidade disponível.", exemplo: temPreco ? padrao.exemplo : "A IA responde se tem o produto, sem você precisar olhar." };
    if (temPreco) return { titulo: "Produtos", dados: "Preço de cada produto.", exemplo: "A IA responde quanto custa cada produto, sem você precisar olhar." };
    return { titulo: "Produtos", dados: "Nome de cada produto.", exemplo: "A IA sabe quais produtos você vende, sem você precisar olhar." };
  }
  return { titulo: padrao.titulo, dados: padrao.dados, exemplo: padrao.exemplo };
}

/**
 * Os ganhos de um sistema do catálogo: só fica `disponivel` o que a receita
 * conferida cobre (área em `leituras`, evento com passos em `eventos`), e só
 * vem `marcado` o que está disponível. Os textos de cada área saem dos campos
 * que a leitura mapeia. Receita nula (ainda não conferida) não libera nada.
 */
export function ganhosDaReceita(receita: ReceitaMinima | null | undefined, sistema: string) {
  const leituras = ehObj(receita?.leituras) ? receita!.leituras! : {};
  const temEstoque = ehObj(leituras.estoque);
  return {
    ver: GANHOS_VER.filter((g) => g.pronto).map((g) => {
      const leitura = leituras[g.area];
      const disponivel = ehObj(leitura);
      const textos = disponivel && ehObj(leitura.mapear)
        ? textosDoGanhoVer(g.area, leitura.mapear, temEstoque || "estoque" in leitura.mapear)
        : {};
      return { ...g, ...textos, disponivel, marcado: g.marcado && disponivel };
    }),
    fazer: GANHOS_FAZER.filter((g) => g.pronto).map((g) => {
      const disponivel = temPassos(receita, g.evento);
      return {
        ...g,
        titulo: comSistema(g.titulo, sistema),
        exemplo: g.exemplo === undefined ? undefined : comSistema(g.exemplo, sistema),
        disponivel,
        marcado: g.marcado && disponivel,
      };
    }),
  };
}
