import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useOrgId } from "@/hooks/useOrgId";

export type DefinicaoDeCampo = Database["public"]["Tables"]["custom_field_definitions"]["Row"];

/**
 * As definições dos campos personalizados de uma entidade, na ordem da configuração.
 * O valor mora no `custom_fields` do registro; a definição dá o rótulo e a ordem.
 */
export function useDefinicoesDeCampos(entidade: "deal" | "contact" | "company") {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["custom-field-definitions", orgId, entidade],
    // Sem organização, segura: a consulta sem filtro de org não pode sair.
    enabled: !!orgId,
    queryFn: async (): Promise<DefinicaoDeCampo[]> => {
      const { data, error } = await supabase
        .from("custom_field_definitions")
        .select("*")
        .eq("org_id", orgId as string)
        .eq("entity_type", entidade)
        .order("field_order", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}
