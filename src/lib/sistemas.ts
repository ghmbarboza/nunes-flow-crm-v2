// Catálogo dos sistemas mapeados (Bling, Omie, Tiny) no front.
// Lê os mesmos JSON das edge functions (supabase/functions/_shared/sistemas/)
// e monta o catálogo com a mesma função do lado Deno (catalogo.ts): a ordem,
// a conferência da forma e a busca por id ficam num lugar só.

import bling from "../../supabase/functions/_shared/sistemas/bling.json";
import omie from "../../supabase/functions/_shared/sistemas/omie.json";
import tiny from "../../supabase/functions/_shared/sistemas/tiny.json";
import { montarCatalogo, type IdSistema, type Sistema } from "../../supabase/functions/_shared/sistemas/catalogo.ts";

export type {
  AreaLeitura, AuthCorpo, AuthV2, Leitura, ReceitaV2,
} from "../../supabase/functions/_shared/sistemas/index.ts";
export {
  IDS_SISTEMAS, receitaDaConexao,
  type AplicativoDoSistema, type CampoDaChave, type ChaveDoSistema, type Fonte, type IdSistema, type NaoLibera, type OauthDoSistema, type Sistema,
} from "../../supabase/functions/_shared/sistemas/catalogo.ts";
export {
  GANHOS_FAZER, GANHOS_VER, comSistema, eventoDaAcao, eventosLiberados, ganhosDaReceita, textosDoGanhoVer,
  type AcaoFazer, type AreaVer, type GanhoFazer, type GanhoVer,
} from "../../supabase/functions/_shared/sistemas/ganhos";

export const SISTEMAS: readonly Sistema[] = montarCatalogo({ bling, omie, tiny });

export function sistemaPorId(id: string | null | undefined): Sistema | null {
  return SISTEMAS.find((s) => s.id === (id as IdSistema)) ?? null;
}

/** Minúsculas, sem acento, só letras, números e espaço simples. */
export function normalizarNome(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Reconhece o sistema pelo que a pessoa escreveu ("bling erp", "Omie",
 * "tiny erp", "olist tiny", "Uso o Bling."). Procura o apelido inteiro, como
 * palavra, no texto. Mais de um sistema no texto, ou nenhum: null.
 */
export function sistemaPorNome(nome: string | null | undefined): Sistema | null {
  if (!nome) return null;
  const texto = ` ${normalizarNome(nome)} `;
  if (!texto.trim()) return null;
  const achados = SISTEMAS.filter((s) =>
    s.apelidos.some((a) => {
      const apelido = normalizarNome(a);
      return apelido && texto.includes(` ${apelido} `);
    }),
  );
  return achados.length === 1 ? achados[0] : null;
}

export function idSistemaPorNome(nome: string | null | undefined): IdSistema | null {
  return sistemaPorNome(nome)?.id ?? null;
}

/**
 * Mensagem pronta para o dono mandar ao suporte do sistema quando não achamos
 * o manual de conexão (ou a chave). Texto aprovado no doc da jornada; os termos
 * técnicos vão entre aspas porque quem lê é o suporte. `sistema` é o nome como
 * ele escreveu (ou o do catálogo). Sem empresa, a apresentação fica sem ela; sem
 * nome, a mensagem termina no "Obrigado!". Sem o nome do sistema, ela fala do
 * "meu sistema" (nunca "Sou cliente do .").
 */
export function mensagemParaOSuporte({ sistema, empresa, nome }: { sistema?: string | null; empresa?: string | null; nome?: string | null }): string {
  const s = sistema?.trim();
  const n = nome?.trim();
  const e = empresa?.trim();
  const apresentacao = s
    ? (e ? `Olá! Sou cliente do ${s} na empresa ${e}.` : `Olá! Sou cliente do ${s}.`)
    : (e ? `Olá! Sou cliente de vocês na empresa ${e}.` : "Olá! Sou cliente de vocês.");
  return [
    `${apresentacao} Quero conectar o meu ${s || "sistema"} a outro programa que uso, o Flow CRM, da Viver de IA. Vocês podem me enviar:`,
    '1. o manual de conexão de vocês (também chamado de "documentação da API"), em link ou PDF;',
    '2. o passo a passo para eu gerar a minha chave de acesso (também chamada de "token" ou "chave de API").',
    "Obrigado!",
    ...(n ? [n] : []),
  ].join("\n");
}
