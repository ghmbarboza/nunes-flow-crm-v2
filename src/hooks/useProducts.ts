import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { todasAsLinhas } from "@/lib/paginas";
import { chaveDoNome } from "@/lib/produtos";
import type { Database } from "@/integrations/supabase/types";

export type Product = Database["public"]["Tables"]["products"]["Row"];
export type ProductInsert = Database["public"]["Tables"]["products"]["Insert"];

export function useProducts() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["products", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<Product[]> => {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .eq("org_id", orgId!)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Só os produtos ativos — usado no seletor de produtos do deal. */
export function useActiveProducts() {
  const { data, ...rest } = useProducts();
  return { data: (data ?? []).filter((p) => p.is_active), ...rest };
}

export interface ProductMetrics {
  deals_in_progress: number;
  deals_won: number;
  total_revenue: number;
}

/**
 * Métricas de pipeline por produto (Parte 7 do Sprint 10B), da view
 * products_with_metrics: quantos deals abertos e ganhos citam cada produto.
 * Mapa por id para a tabela juntar sem reordenar a query principal.
 */
export function useProductMetrics() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["product-metrics", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<Map<string, ProductMetrics>> => {
      const { data, error } = await supabase
        .from("products_with_metrics")
        .select("id, deals_in_progress, deals_won, total_revenue")
        .eq("org_id", orgId!);
      if (error) throw error;
      return new Map(
        (data ?? [])
          .filter((r) => r.id)
          .map((r) => [
            r.id as string,
            {
              deals_in_progress: Number(r.deals_in_progress ?? 0),
              deals_won: Number(r.deals_won ?? 0),
              total_revenue: Number(r.total_revenue ?? 0),
            },
          ]),
      );
    },
  });
}

export function useCreateProduct() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: Omit<ProductInsert, "org_id">) => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      const { data, error } = await supabase
        .from("products")
        .insert({ ...input, org_id: orgId })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products", orgId] }),
  });
}

export function useUpdateProduct() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & Partial<ProductInsert>) => {
      const { error } = await supabase
        .from("products")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products", orgId] }),
  });
}

export function useDeleteProduct() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("products").delete().eq("id", id);
      if (error) {
        // FK ON DELETE RESTRICT: o produto está vinculado a algum negócio.
        if (error.code === "23503") {
          throw new Error("Este produto está vinculado a um ou mais negócios. Desative-o em vez de excluir.");
        }
        throw error;
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products", orgId] }),
  });
}

/** Um produto pelo nome, para a checagem de duplicados. */
export interface ProdutoPorNome {
  id: string;
  name: string;
}

/**
 * Todos os produtos da organização pela chave do nome (`chaveDoNome`), lidos em páginas: com mais
 * de 1.000 produtos, a checagem de duplicados não pode olhar só a primeira página. Ativos e
 * inativos contam: um inativo com o mesmo nome também é o mesmo produto. Os de demonstração não:
 * "Remover dados de demonstração" apaga esses, e o produto de verdade não pode depender deles.
 */
export async function buscarProdutosPorNome(orgId: string): Promise<Map<string, ProdutoPorNome>> {
  const linhas = await todasAsLinhas<ProdutoPorNome>((de, ate) =>
    supabase.from("products").select("id, name").eq("org_id", orgId).eq("is_demo", false).order("id").range(de, ate),
  );
  const mapa = new Map<string, ProdutoPorNome>();
  for (const linha of linhas) {
    const chave = chaveDoNome(linha.name ?? "");
    if (chave && !mapa.has(chave)) mapa.set(chave, linha);
  }
  return mapa;
}

/** Os produtos pelo nome, para a prévia da importação marcar o que já existe. Só lê com `ativo`. */
export function useProdutosPorNome(ativo: boolean) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["products", orgId, "por-nome"],
    enabled: ativo && !!orgId,
    queryFn: () => buscarProdutosPorNome(orgId!),
  });
}

/**
 * O produto (outro que não `excluirId`) com o mesmo nome, ou null. É a checagem do formulário de
 * produto antes de gravar: nome repetido não vira produto novo. Na edição, o formulário só
 * pergunta quando o nome mudou: um duplicado antigo não trava a edição do outro.
 */
export function useProdutoComMesmoNome() {
  const orgId = useOrgId();
  return useMutation({
    mutationFn: async ({ nome, excluirId }: { nome: string; excluirId?: string }): Promise<Product | null> => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      const chave = chaveDoNome(nome);
      if (!chave) return null;
      const achado = (await buscarProdutosPorNome(orgId)).get(chave);
      if (!achado || achado.id === excluirId) return null;
      // A linha inteira: "Abrir o produto" troca a janela para a edição dele.
      const { data, error } = await supabase.from("products").select("*").eq("id", achado.id).maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
  });
}

/**
 * Importação CSV: insere em lote e devolve quantos entraram e quantos foram pulados. Antes de
 * inserir, confere de novo no banco (a prévia pode ter ficado velha): linha com o nome de um
 * produto que já existe, ou repetida no próprio lote, não entra.
 */
export function useImportProducts() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (rows: Omit<ProductInsert, "org_id">[]): Promise<{ inserted: number; puladas: number }> => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      if (rows.length === 0) return { inserted: 0, puladas: 0 };
      const existentes = await buscarProdutosPorNome(orgId);
      const vistas = new Set<string>();
      let puladas = 0;
      const novas = rows.filter((r) => {
        const chave = chaveDoNome(r.name ?? "");
        // Sem nome não entra (a prévia já barra), mas não conta como "já existia".
        if (!chave) return false;
        if (existentes.has(chave) || vistas.has(chave)) {
          puladas += 1;
          return false;
        }
        vistas.add(chave);
        return true;
      });
      if (novas.length === 0) return { inserted: 0, puladas };
      const { data, error } = await supabase
        .from("products")
        .insert(novas.map((r) => ({ ...r, org_id: orgId })))
        .select("id");
      if (error) throw error;
      return { inserted: data?.length ?? 0, puladas };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products", orgId] }),
  });
}
