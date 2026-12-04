import {
  Award,
  Bell,
  Briefcase,
  CalendarClock,
  ClipboardList,
  Code2,
  Filter,
  Library,
  Mail,
  Megaphone,
  MessageSquareText,
  Plug,
  Rocket,
  Smartphone,
  Sparkles,
  Upload,
  UserCog,
  UserRound,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/**
 * O catálogo de Configurações (docs/spec-ux-configuracoes.md): os itens, os grupos da
 * entrada e o que cada endereço abre. `/settings` é a entrada, com um cartão por item;
 * `/settings/<item>` é a página do item. O catálogo de telas do assistente
 * (supabase/functions/_shared/assistente/telas.ts) tem um teste contra este.
 *
 * O segmento de cada item é o de antes da entrada nova (os links salvos, a ajuda e o
 * assistente usam esses endereços); só o Geral virou dois itens, Seu perfil e Empresa.
 */
export const ITENS_DAS_CONFIGURACOES = [
  "perfil",
  "empresa",
  "team",
  "notifications",
  "funil",
  "capture",
  "importacao",
  "pontuacao",
  "canais",
  "ia",
  "agenda",
  "atendimento",
  "email",
  "automations",
  "campaigns",
  "library",
  "integrations",
  "api",
  "inicio",
] as const;

export type ItemDasConfiguracoes = (typeof ITENS_DAS_CONFIGURACOES)[number];

export interface DadosDoItem {
  /** O nome do item: o título do cartão e o h1 da página dele. */
  titulo: string;
  /** A linha do cartão: uma frase curta do que o item faz, sem jargão. "e‑mail" leva o hífen que não quebra (U+2011): a linha não parte em "e-" e "mail". */
  descricao: string;
  icone: LucideIcon;
  /** Só administrador. Hoje a rota inteira é de administrador (o `SoAdmin` do App.tsx). */
  admin?: boolean;
  /** A largura da página do item: formulário em leitura, lista em lista, grade em conteúdo. */
  largura: "leitura" | "lista" | "conteudo";
}

export const DADOS_DOS_ITENS: Readonly<Record<ItemDasConfiguracoes, DadosDoItem>> = {
  perfil: {
    titulo: "Seu perfil",
    descricao: "Seu nome, foto, telefone e senha.",
    icone: UserRound,
    largura: "leitura",
  },
  empresa: {
    titulo: "Empresa",
    descricao: "Os dados da empresa que a IA usa e o contato do suporte.",
    icone: Briefcase,
    // O RLS recusa o update da organização vindo de um membro.
    admin: true,
    largura: "leitura",
  },
  team: {
    titulo: "Usuários",
    descricao: "Quem usa a plataforma, o papel de cada um e as regras de acesso.",
    icone: UserCog,
    largura: "lista",
  },
  notifications: {
    titulo: "Notificações",
    descricao: "O que cada pessoa recebe e por onde: app, e‑mail ou WhatsApp.",
    icone: Bell,
    largura: "lista",
  },
  funil: {
    titulo: "Funil",
    descricao: "As etapas de cada funil e como as conversas entram nele.",
    icone: Filter,
    largura: "lista",
  },
  capture: {
    titulo: "Formulários",
    descricao: "Formulários para o seu site que levam os contatos ao funil.",
    icone: ClipboardList,
    admin: true,
    largura: "lista",
  },
  importacao: {
    titulo: "Importação",
    descricao: "Traga contatos, negócios e conversas de planilhas e de outras ferramentas.",
    icone: Upload,
    admin: true,
    largura: "lista",
  },
  pontuacao: {
    titulo: "Pontuação",
    descricao: "Os pontos que cada contato ganha com mensagens, conversas e a IA.",
    icone: Award,
    admin: true,
    largura: "lista",
  },
  canais: {
    titulo: "Canais",
    descricao: "Os números e contas de WhatsApp, Instagram e outros canais.",
    icone: Smartphone,
    admin: true,
    largura: "lista",
  },
  ia: {
    titulo: "IA",
    descricao: "Como a IA atende: o jeito de falar, o que ela sabe e o que pode fazer.",
    icone: Sparkles,
    admin: true,
    largura: "lista",
  },
  agenda: {
    titulo: "Agenda",
    descricao: "Seu calendário e as regras para a IA marcar reuniões.",
    icone: CalendarClock,
    largura: "leitura",
  },
  atendimento: {
    titulo: "Respostas rápidas",
    descricao: "Mensagens prontas, tempo de resposta e pesquisa de satisfação.",
    icone: MessageSquareText,
    largura: "lista",
  },
  email: {
    titulo: "E-mail",
    descricao: "Por onde saem os e‑mails da empresa.",
    icone: Mail,
    admin: true,
    largura: "leitura",
  },
  automations: {
    titulo: "Automações",
    descricao: "O que roda sozinho: regras e sequências de mensagens.",
    icone: Workflow,
    largura: "conteudo",
  },
  campaigns: {
    titulo: "Campanhas",
    descricao: "Mensagens em massa pelo WhatsApp oficial.",
    icone: Megaphone,
    largura: "conteudo",
  },
  library: {
    titulo: "Biblioteca de modelos",
    descricao: "Modelos prontos para ativar e ajustar.",
    icone: Library,
    largura: "conteudo",
  },
  integrations: {
    titulo: "Integrações",
    descricao: "Os sistemas da empresa, a voz, o calendário e outras ferramentas.",
    icone: Plug,
    admin: true,
    largura: "conteudo",
  },
  api: {
    titulo: "API",
    descricao: "Chaves para outras ferramentas acessarem o CRM.",
    icone: Code2,
    admin: true,
    largura: "lista",
  },
  inicio: {
    titulo: "Primeiros passos",
    descricao: "Ajuste o seu CRM, refaça a configuração ou use dados de exemplo.",
    icone: Rocket,
    admin: true,
    largura: "lista",
  },
};

/** Os grupos da entrada, com os mesmos nomes do menu principal. */
export const GRUPOS_DAS_CONFIGURACOES: readonly { titulo: string; itens: readonly ItemDasConfiguracoes[] }[] = [
  { titulo: "Conta", itens: ["perfil", "empresa", "team", "notifications"] },
  { titulo: "Vendas", itens: ["funil", "capture", "importacao", "pontuacao"] },
  { titulo: "Atendimento", itens: ["canais", "ia", "agenda", "atendimento", "email"] },
  { titulo: "Automação", itens: ["automations", "campaigns", "library"] },
  { titulo: "Conexões", itens: ["integrations", "api"] },
  { titulo: "Começar", itens: ["inicio"] },
];

/** A entrada das Configurações. */
export const CAMINHO_DA_ENTRADA = "/settings";

/** "/settings/<item>". */
export const caminhoDoItem = (item: ItemDasConfiguracoes) => `${CAMINHO_DA_ENTRADA}/${item}`;

export function ehItemDasConfiguracoes(valor: string): valor is ItemDasConfiguracoes {
  return (ITENS_DAS_CONFIGURACOES as readonly string[]).includes(valor);
}

/** Os endereços de antes: as abas antigas e o Geral, que virou Seu perfil e Empresa. */
const ROTA_LEGADA: Readonly<Record<string, string>> = {
  general: "/settings/perfil",
  channels: "/settings/canais",
  pipeline: "/settings/funil",
  sequences: "/settings/automations?secao=cadencias",
  "follow-up": "/settings/automations?secao=cadencias",
  security: "/settings/team#seguranca",
  onboarding: "/settings/inicio",
  demonstration: "/settings/inicio#demonstracao",
};

/**
 * Links antigos com parâmetro que mudaram de lugar: o Funil saiu de Automações, os Canais
 * saíram de Integrações e a importação de conversas foi para Importação. A ajuda e o
 * assistente ainda mandam esses links. O `#` vai junto.
 */
function destinoDoLinkAntigo(segmento: string, search: string, hash: string): string | null {
  const params = new URLSearchParams(search);
  if (segmento === "automations" && params.get("secao") === "funil") return `/settings/funil${hash}`;
  if (segmento === "integrations" && params.get("integration") === "channels") return `/settings/canais${hash}`;
  if (segmento === "integrations" && params.get("integration") === "import-history") {
    return `/settings/importacao?secao=conversas${hash}`;
  }
  return null;
}

export type RotaDasConfiguracoes =
  | { tipo: "entrada" }
  | { tipo: "item"; item: ItemDasConfiguracoes }
  | { tipo: "redirecionar"; para: string };

/**
 * O que o endereço abre. Contrato: `/settings` (com ou sem a barra do fim) é a entrada;
 * o segmento de um item abre o item; com sobra no caminho (`/settings/ia/versoes`), leva
 * ao item, com a busca e o `#` (o assistente reconhece o item pelo caminho exato); um
 * endereço antigo leva ao novo; qualquer outro segmento volta à entrada.
 */
export function rotaDasConfiguracoes(pathname: string, search: string, hash: string): RotaDasConfiguracoes {
  const depois = pathname.replace(/^\/settings\/?/, "");
  const segmento = depois.split("/")[0];
  if (!segmento) return { tipo: "entrada" };
  // hasOwnProperty: "constructor" e afins não são endereço antigo.
  if (Object.prototype.hasOwnProperty.call(ROTA_LEGADA, segmento)) return { tipo: "redirecionar", para: ROTA_LEGADA[segmento] };
  const antigo = destinoDoLinkAntigo(segmento, search, hash);
  if (antigo) return { tipo: "redirecionar", para: antigo };
  if (ehItemDasConfiguracoes(segmento)) {
    if (depois !== segmento) return { tipo: "redirecionar", para: `${caminhoDoItem(segmento)}${search}${hash}` };
    return { tipo: "item", item: segmento };
  }
  return { tipo: "redirecionar", para: CAMINHO_DA_ENTRADA };
}

/** A pessoa abre o item: o de administrador só para quem é administrador. */
export const podeAbrir = (item: ItemDasConfiguracoes, ehAdmin: boolean) => ehAdmin || !DADOS_DOS_ITENS[item].admin;
