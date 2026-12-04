import {
  Building2,
  CalendarDays,
  CheckSquare,
  HelpCircle,
  LayoutDashboard,
  Mail,
  MessageCircle,
  Mic,
  Package,
  Settings,
  Target,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import { AREA_FIXA, type MenuDoModelo } from "@/lib/modeloDoCRM";

/**
 * As áreas da plataforma: fonte única do menu lateral, do dock do celular, da
 * trilha do topo, do menu "Mais" e do tour (que mede `menu-{id}` e `dock-{id}`).
 *
 * Os grupos seguem o trabalho: o Dashboard sozinho no topo, depois Vendas,
 * Atendimento e Análises. Os rótulos são os nomes acessíveis dos links: os
 * testes e2e clicam neles pelo nome exato, então não mudam sem mudar os testes.
 *
 * A empresa que aprovou um modelo (o CRM planejado, `src/lib/modeloDoCRM.ts`)
 * vê o menu dele: `menuDaEmpresa` diz os grupos, o dock e a tela que abre
 * primeiro. O Dashboard vem sempre em primeiro, com ou sem modelo.
 */
export type GrupoArea = "inicio" | "vendas" | "atendimento" | "analises" | "rodape";

export interface Area {
  id: string;
  /** Nome no menu, na trilha e no nome acessível do link. */
  rotulo: string;
  /** Rótulo curto do dock do celular. */
  curto: string;
  caminho: string;
  grupo: GrupoArea;
  icone: LucideIcon;
  /** Uma linha sobre o que a área tem (o tour e o menu "Mais" usam). */
  descricao: string;
  /** Só admin vê (some do menu, do "Mais" e do tour para quem é da equipe). */
  soAdmin?: boolean;
  /** Fica no dock do celular (os outros ficam no "Mais"). */
  noDock?: boolean;
}

/** Os grupos do menu sem modelo, na ordem. O do Dashboard não tem título: fica sozinho no topo. */
export const GRUPOS: readonly { id: Exclude<GrupoArea, "rodape">; titulo: string | null }[] = [
  { id: "inicio", titulo: null },
  { id: "vendas", titulo: "Vendas" },
  { id: "atendimento", titulo: "Atendimento" },
  { id: "analises", titulo: "Análises" },
];

export const AREAS: Area[] = [
  {
    id: "dashboard",
    rotulo: "Dashboard",
    curto: "Início",
    caminho: "/dashboard",
    grupo: "inicio",
    icone: LayoutDashboard,
    descricao: "Os números das vendas e do atendimento, num lugar só.",
    noDock: true,
  },
  {
    id: "negocios",
    rotulo: "Negócios",
    curto: "Negócios",
    caminho: "/deals",
    grupo: "vendas",
    icone: TrendingUp,
    descricao: "O funil de vendas, com cada negócio na etapa em que está.",
    noDock: true,
  },
  {
    id: "contatos",
    rotulo: "Contatos",
    curto: "Contatos",
    caminho: "/contacts",
    grupo: "vendas",
    icone: Users,
    descricao: "Todas as pessoas com quem a empresa fala, com o histórico de cada uma.",
    noDock: true,
  },
  {
    id: "empresas",
    rotulo: "Empresas",
    curto: "Empresas",
    caminho: "/companies",
    grupo: "vendas",
    icone: Building2,
    descricao: "As empresas dos seus contatos, com os negócios de cada uma.",
  },
  {
    id: "tarefas",
    rotulo: "Tarefas",
    curto: "Tarefas",
    caminho: "/tasks",
    grupo: "vendas",
    icone: CheckSquare,
    descricao: "O que precisa ser feito, por quem e até quando.",
  },
  {
    id: "agenda",
    rotulo: "Agenda",
    curto: "Agenda",
    caminho: "/agenda",
    grupo: "vendas",
    icone: CalendarDays,
    descricao: "Reuniões, ligações e compromissos marcados com os contatos.",
  },
  {
    id: "produtos",
    rotulo: "Produtos/Serviços",
    curto: "Produtos",
    caminho: "/products",
    grupo: "vendas",
    icone: Package,
    descricao: "O que a empresa vende, com preço, para usar nos negócios.",
  },
  {
    id: "whatsapp",
    rotulo: "WhatsApp",
    curto: "Conversas",
    caminho: "/whatsapp",
    grupo: "atendimento",
    icone: MessageCircle,
    descricao: "As conversas do WhatsApp. Você pode assumir qualquer uma.",
    noDock: true,
  },
  {
    id: "email",
    rotulo: "Email",
    curto: "Email",
    caminho: "/inbox",
    grupo: "atendimento",
    icone: Mail,
    descricao: "A caixa de entrada dos e-mails trocados com os contatos.",
  },
  {
    id: "voz",
    rotulo: "Voz",
    curto: "Voz",
    caminho: "/voz",
    grupo: "atendimento",
    icone: Mic,
    descricao: "As ligações feitas e recebidas, com o resumo de cada uma.",
  },
  {
    id: "metas",
    rotulo: "Metas",
    curto: "Metas",
    caminho: "/sales-goals",
    grupo: "analises",
    icone: Target,
    descricao: "As metas de venda do time e quanto já foi feito de cada uma.",
  },
  {
    id: "configuracoes",
    rotulo: "Configurações",
    curto: "Config.",
    caminho: "/settings",
    grupo: "rodape",
    icone: Settings,
    descricao: "Canais, equipe, integrações e o jeito de trabalhar da empresa.",
    soAdmin: true,
  },
  {
    id: "ajuda",
    rotulo: "Ajuda",
    curto: "Ajuda",
    caminho: "/help",
    grupo: "rodape",
    icone: HelpCircle,
    descricao: "Guias rápidos e respostas para as dúvidas mais comuns.",
  },
];

/** As áreas que a pessoa vê: quem é da equipe não vê as `soAdmin`. */
export function areasVisiveis(isAdmin: boolean): Area[] {
  return AREAS.filter((a) => isAdmin || !a.soAdmin);
}

/** Um grupo do menu, com o título que aparece em cima dele (null: grupo sem título). */
export interface BlocoDoMenu {
  id: string;
  titulo: string | null;
  areas: Area[];
}

/** O menu que a pessoa vê: os grupos de cima, o rodapé, o dock do celular e a tela que abre primeiro. */
export interface MenuDaEmpresa {
  blocos: BlocoDoMenu[];
  /** Configurações (só admin) e Ajuda: sempre, com ou sem modelo. */
  rodape: Area[];
  /** As áreas do dock do celular; o resto fica atrás do botão "Mais". */
  dock: Area[];
  /** A área que abre quando a pessoa entra na plataforma. */
  inicio: Area;
}

/** Os grupos do menu de quem aprovou um modelo. */
export const BLOCO_DO_MODELO = { id: "seu-crm", titulo: "Seu CRM" } as const;
export const BLOCO_DO_MAIS = { id: "mais", titulo: "Mais" } as const;

const VAGAS_NO_DOCK = 4;

/**
 * O menu da empresa. Sem modelo: o Dashboard no topo, os grupos Vendas,
 * Atendimento e Análises, o dock de sempre e o Dashboard na entrada. Com
 * modelo: o grupo "Seu CRM" (o Dashboard e depois as áreas dele, na ordem), o
 * grupo "Mais" (as outras, na ordem de sempre; nenhuma some), o dock com as
 * primeiras do "Seu CRM" e a entrada na tela que o modelo escolheu.
 *
 * Do modelo só entram as áreas e a tela inicial: a prévia do planejador usa a
 * mesma função com o rascunho, antes de existir um modelo aprovado. Por isso o
 * Dashboard entra aqui também, e não só na leitura do modelo gravado.
 */
export function menuDaEmpresa(isAdmin: boolean, modelo: MenuDoModelo | null): MenuDaEmpresa {
  const visiveis = areasVisiveis(isAdmin);
  const rodape = visiveis.filter((a) => a.grupo === "rodape");
  const principais = visiveis.filter((a) => a.grupo !== "rodape");
  const doModelo = (modelo?.areas ?? [])
    .map((id) => principais.find((a) => a.id === id))
    .filter((a): a is Area => !!a);

  // Conta só o que o modelo traz: o Dashboard que a regra acrescenta abaixo não conta. Modelo sem
  // nenhuma área conhecida é o menu sem modelo.
  if (!modelo || doModelo.length === 0) {
    return {
      blocos: GRUPOS.map((g) => ({ id: g.id, titulo: g.titulo, areas: principais.filter((a) => a.grupo === g.id) })).filter(
        (b) => b.areas.length > 0,
      ),
      rodape,
      dock: principais.filter((a) => a.noDock),
      inicio: principais.find((a) => a.id === "dashboard") ?? principais[0],
    };
  }

  // O Dashboard fica sempre em primeiro, mesmo que o modelo não o traga ou o traga em outro lugar.
  const fixa = principais.find((a) => a.id === AREA_FIXA);
  const seuCrm = fixa ? [fixa, ...doModelo.filter((a) => a !== fixa)] : doModelo;
  const resto = principais.filter((a) => !seuCrm.includes(a));
  return {
    blocos: [
      { ...BLOCO_DO_MODELO, areas: seuCrm },
      ...(resto.length > 0 ? [{ ...BLOCO_DO_MAIS, areas: resto }] : []),
    ],
    rodape,
    // Modelo com menos de quatro áreas: o dock completa com as primeiras do "Mais".
    dock: [...seuCrm, ...resto].slice(0, VAGAS_NO_DOCK),
    // Tela inicial fora do menu (modelo torto): abre a primeira do "Seu CRM", o Dashboard.
    inicio: seuCrm.find((a) => a.id === modelo.abre_em) ?? seuCrm[0],
  };
}

/** Para onde a pessoa vai ao entrar na plataforma: a tela do modelo; sem modelo, o Dashboard. */
export function caminhoInicial(modelo: MenuDoModelo | null): string {
  return menuDaEmpresa(false, modelo).inicio.caminho;
}

/**
 * O rótulo de uma área no dock. O Dashboard se chama "Início" enquanto é ele
 * que abre primeiro; quando o modelo abre em outra tela, leva o próprio nome.
 */
export function rotuloNoDock(area: Area, menu: MenuDaEmpresa): string {
  return area.id === "dashboard" && menu.inicio.id !== "dashboard" ? area.rotulo : area.curto;
}

/**
 * A área de um caminho, inclusive das rotas filhas (`/contacts/123` é
 * Contatos, `/settings/team` é Configurações). Sem área (ex.: `/perfil`), null.
 */
export function areaDoCaminho(pathname: string): Area | null {
  const limpo = pathname.replace(/\/+$/, "") || "/";
  let melhor: Area | null = null;
  for (const area of AREAS) {
    if (limpo === area.caminho || limpo.startsWith(`${area.caminho}/`)) {
      if (!melhor || area.caminho.length > melhor.caminho.length) melhor = area;
    }
  }
  return melhor;
}

const LIMITE_EMPRESA = 26;

/** O nome da empresa cortado em 26 letras; sem nome, o do produto. */
export function nomeDaEmpresa(nome: string | null | undefined): string {
  const limpo = (nome ?? "").trim();
  if (!limpo) return "Flow CRM";
  return limpo.length > LIMITE_EMPRESA ? `${limpo.slice(0, LIMITE_EMPRESA).trimEnd()}…` : limpo;
}
