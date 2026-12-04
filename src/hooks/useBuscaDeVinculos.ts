import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";

/**
 * Busca de contato e empresa para os campos do formulário de negócio.
 *
 * A busca é no servidor porque `useContacts` traz no máximo 1.000 linhas e a
 * org pode ter mais. Até 20 resultados; com o texto vazio, os mais recentes.
 */

export interface OpcaoDeVinculo {
  id: string;
  nome: string;
  detalhe?: string | null;
  company_id?: string | null;
  /** A empresa do contato, para o formulário preencher a empresa vazia sem outra consulta. */
  empresa?: { id: string; nome: string } | null;
}

/** Prefixos das chaves: quem cria contato ou empresa invalida a busca por eles. */
export const CHAVE_BUSCA_DE_CONTATOS = "busca-de-contatos";
export const CHAVE_BUSCA_DE_EMPRESAS = "busca-de-empresas";
export const LIMITE_DA_BUSCA = 20;

// Texto longo não acha nada a mais e só pesa na URL.
const TAMANHO_MAXIMO = 80;
// Cada palavra vira um filtro; mais que isso não ajuda a achar.
const MAXIMO_DE_PALAVRAS = 5;

/**
 * O texto vira filtro seguro do PostgREST. Vírgula e parênteses montam o
 * `.or(...)`, `*` é o curinga, aspas e barra mudam a leitura do valor: saem
 * (viram espaço). `%` e `_` são curingas do LIKE: ficam, escapados, para achar
 * o caractere de verdade (como em "joao_silva@").
 */
export function textoDaBusca(texto: string): string {
  return texto
    .replace(/[,()*"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TAMANHO_MAXIMO)
    .trim()
    .replace(/[%_]/g, (c) => `\\${c}`);
}

/** As palavras do texto já seguro. Cada uma precisa aparecer em algum campo. */
export function palavrasDaBusca(texto: string): string[] {
  const seguro = textoDaBusca(texto);
  return seguro ? seguro.split(" ").slice(0, MAXIMO_DE_PALAVRAS) : [];
}

const CAMPOS_DE_CONTATO = ["first_name", "last_name", "email", "phone", "whatsapp_phone"] as const;
const CAMPOS_DE_TELEFONE = ["phone", "whatsapp_phone"] as const;

/**
 * Um `.or(...)` por palavra: "Ana Souza" acha first_name "Ana" com last_name
 * "Souza", porque os filtros se somam (E) entre as palavras. O lead do
 * WhatsApp costuma ter só `whatsapp_phone`, em dígitos: palavra com dígitos
 * ("9999-8888") busca também só os dígitos nos dois telefones.
 */
export function filtrosDeContato(texto: string): string[] {
  return palavrasDaBusca(texto).map((p) => {
    const filtros = CAMPOS_DE_CONTATO.map((c) => `${c}.ilike.*${p}*`);
    const digitos = p.replace(/\D/g, "");
    if (digitos && digitos !== p) {
      for (const c of CAMPOS_DE_TELEFONE) filtros.push(`${c}.ilike.*${digitos}*`);
    }
    return filtros.join(",");
  });
}

/**
 * Reaproveita a lista anterior enquanto a nova chega, para o campo não piscar,
 * mas só na mesma org: a lista de outra org não pode aparecer nem por um instante.
 */
function listaAnteriorDaMesmaOrg(orgId: string | null) {
  return (anterior: OpcaoDeVinculo[] | undefined, consulta?: { queryKey: readonly unknown[] }) =>
    consulta && consulta.queryKey[1] === orgId ? anterior : undefined;
}

export function useBuscaDeContatos(texto: string): UseQueryResult<OpcaoDeVinculo[]> {
  const orgId = useOrgId();
  const busca = textoDaBusca(texto);
  return useQuery({
    queryKey: [CHAVE_BUSCA_DE_CONTATOS, orgId, busca],
    enabled: !!orgId,
    placeholderData: listaAnteriorDaMesmaOrg(orgId),
    queryFn: async (): Promise<OpcaoDeVinculo[]> => {
      let q = supabase
        .from("contacts")
        .select("id, first_name, last_name, email, phone, whatsapp_phone, company_id, company:companies(id, name)")
        .eq("org_id", orgId!)
        // Contato absorvido por um merge não pode ganhar negócio novo.
        .is("merged_into_id", null);
      for (const filtro of filtrosDeContato(texto)) q = q.or(filtro);
      const ordenada = busca
        ? q.order("first_name", { ascending: true })
        : q.order("created_at", { ascending: false });
      const { data, error } = await ordenada.limit(LIMITE_DA_BUSCA);
      if (error) throw error;
      return (data ?? []).map((c) => ({
        id: c.id,
        nome: [c.first_name, c.last_name].filter(Boolean).join(" "),
        detalhe: c.email ?? c.phone ?? c.whatsapp_phone ?? null,
        company_id: c.company_id ?? null,
        empresa: c.company ? { id: c.company.id, nome: c.company.name } : null,
      }));
    },
  });
}

export function useBuscaDeEmpresas(texto: string): UseQueryResult<OpcaoDeVinculo[]> {
  const orgId = useOrgId();
  const busca = textoDaBusca(texto);
  return useQuery({
    queryKey: [CHAVE_BUSCA_DE_EMPRESAS, orgId, busca],
    enabled: !!orgId,
    placeholderData: listaAnteriorDaMesmaOrg(orgId),
    queryFn: async (): Promise<OpcaoDeVinculo[]> => {
      let q = supabase.from("companies").select("id, name, domain").eq("org_id", orgId!);
      for (const p of palavrasDaBusca(texto)) q = q.ilike("name", `%${p}%`);
      const ordenada = busca
        ? q.order("name", { ascending: true })
        : q.order("created_at", { ascending: false });
      const { data, error } = await ordenada.limit(LIMITE_DA_BUSCA);
      if (error) throw error;
      return (data ?? []).map((e) => ({ id: e.id, nome: e.name, detalhe: e.domain ?? null }));
    },
  });
}
