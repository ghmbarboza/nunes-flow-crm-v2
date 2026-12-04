import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { useAuth } from "@/hooks/useAuth";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import type { ImportKind, ImportSource } from "@/lib/importacao";
import { FalhaNoMeio, rodarPlanilha, type PortasDaImportacao, type RespostaDoLote } from "@/lib/importacaoSegundoPlano";
import type { Database } from "@/integrations/supabase/types";

export type ImportRow = Database["public"]["Tables"]["imports"]["Row"];
export type ImportRowDetail = Database["public"]["Tables"]["import_rows"]["Row"];

export interface ResultadoImportacao {
  created: number;
  updated: number;
  skipped: number;
  error: number;
  erros: { row_number: number; error: string }[];
}

export function useImports() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["imports", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<ImportRow[]> => {
      const { data, error } = await supabase.from("imports").select("*").eq("org_id", orgId!).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * As portas reais da planilha: a linha de `imports` e a function import-run,
 * com o tratamento de erro de hoje. `orgId` e `userId` são os da sessão no
 * momento em que a importação começa.
 */
export function portasDaPlanilha(sessao: () => { orgId: string | null; userId: string | null }): Omit<PortasDaImportacao, "sincronizar"> {
  return {
    async criarImportacao(p) {
      const { orgId, userId } = sessao();
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      const { data: imp, error } = await supabase.from("imports").insert({
        org_id: orgId, kind: p.kind, source: p.source, file_name: p.fileName, status: "pending",
        mapping: p.mapping as never, created_by: userId,
      }).select("id").single();
      if (error) throw error;
      return imp.id;
    },
    async enviarLote(importId, linhas) {
      const { data, error } = await supabase.functions.invoke("import-run", { body: { import_id: importId, rows: linhas } });
      if (error) throw await erroDeFunction(error, "Falha ao importar.");
      // A resposta boa também tem `error`: a contagem de linhas com erro (número).
      // Só o texto é falha da function.
      if (typeof data?.error === "string") throw new Error(data.error);
      return data as RespostaDoLote;
    },
    async atualizarContas(importId, stats) {
      await supabase.from("imports").update({ stats: stats as never }).eq("id", importId);
    },
    async fecharImportacao(importId, { stats, ...resto }) {
      // Como hoje: o resultado do update não é conferido (a importação já rodou).
      // Sem `stats` (falha no meio), as contas gravadas não são tocadas.
      await supabase.from("imports").update({ ...resto, ...(stats ? { stats: stats as never } : {}) }).eq("id", importId);
    },
  };
}

const semCrm = () => Promise.reject(new Error("A planilha não fala com o CRM de origem."));

/**
 * Cria a importação, manda o arquivo em lotes para a function import-run e
 * fecha com as estatísticas e o relatório de erros. `onProgresso` recebe
 * quantas linhas já foram.
 */
export function useRunImport() {
  const orgId = useOrgId();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      kind: ImportKind;
      source: ImportSource;
      fileName: string;
      headers: string[];
      rows: string[][];
      lineNumbers: number[];
      mapping: Record<number, string>;
      stages: Record<string, string>;
      onProgresso?: (feitas: number, total: number) => void;
    }): Promise<{ importId: string } & ResultadoImportacao> => {
      const { onProgresso, ...plano } = input;
      const portas: PortasDaImportacao = { ...portasDaPlanilha(() => ({ orgId, userId: user?.id ?? null })), sincronizar: semCrm };
      try {
        // O aviso com 0 linhas (antes do primeiro lote) é do motor; a tela de hoje só conta lotes.
        return await rodarPlanilha(portas, { tipo: "planilha", ...plano, funil: null }, (feitas, total) => {
          if (feitas > 0) onProgresso?.(feitas, total);
        });
      } catch (e) {
        // Quem chama hoje recebe o erro original.
        throw e instanceof FalhaNoMeio ? e.causa : e;
      }
    },
    onSuccess: () => {
      for (const key of ["imports", "contacts", "companies", "deals", "activities"]) queryClient.invalidateQueries({ queryKey: [key, orgId] });
    },
  });
}

export function useUndoImport() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (importId: string): Promise<Record<string, number>> => {
      const { data, error } = await supabase.rpc("desfazer_importacao", { p_import: importId });
      if (error) throw error;
      return (data ?? {}) as Record<string, number>;
    },
    onSuccess: () => {
      for (const key of ["imports", "contacts", "companies", "deals", "activities"]) queryClient.invalidateQueries({ queryKey: [key, orgId] });
    },
  });
}
