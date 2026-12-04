import { useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Botao, Campo, CampoSenha } from "@/components/via";
import { s } from "@/components/settings/integracoes/estilos";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import { useOrgId } from "@/hooks/useOrgId";
import { API_KEYS_REGISTRY_KEY } from "@/hooks/useApiKeysRegistry";

/**
 * Bloco padrão de credenciais de um serviço externo (o cofre da organização).
 * Vive só em Configurações > Integrações: as telas de uso (Voz, Agenda, Importação)
 * mostram o estado e apontam para cá. O valor nunca volta para a tela; só se sabe
 * se está cadastrado.
 */
export interface CampoCredencial {
  /** Nome do serviço no cofre (ex.: "twilio_account_sid"). */
  service: string;
  label: string;
  secreto?: boolean;
  placeholder?: string;
}

interface Props {
  campos: CampoCredencial[];
  /** Prefixo dos data-testid: `<prefixo>-<service>` e `<prefixo>-salvar`. */
  testIdPrefix: string;
  mensagemSalvo?: string;
}

/** Quais dos serviços já têm chave ativa na organização (uma consulta só). */
export function useCredenciaisCadastradas(services: string[]) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["org-api-keys-lote", orgId, ...services],
    enabled: !!orgId && services.length > 0,
    queryFn: async (): Promise<Record<string, boolean>> => {
      const { data, error } = await supabase.from("api_keys_registry").select("service_name, is_active").eq("org_id", orgId!).in("service_name", services);
      if (error) throw error;
      const ativos = new Set((data ?? []).filter((r) => r.is_active !== false).map((r) => r.service_name));
      return Object.fromEntries(services.map((s) => [s, ativos.has(s)]));
    },
  });
}

/** Estado "todas cadastradas" de um conjunto de serviços, para o status do card. */
export function useCredenciaisProntas(services: string[]): boolean {
  const { data } = useCredenciaisCadastradas(services);
  return !!data && services.every((s) => data[s]);
}

export function CredenciaisServico({ campos, testIdPrefix, mensagemSalvo = "Credenciais salvas." }: Props) {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const services = campos.map((c) => c.service);
  const { data: cadastradas } = useCredenciaisCadastradas(services);
  const [valores, setValores] = useState<Record<string, string>>({});
  const algumPreenchido = campos.some((c) => (valores[c.service] ?? "").trim());

  const salvar = useMutation({
    mutationFn: async () => {
      const avisos: string[] = [];
      for (const c of campos) {
        const chave = (valores[c.service] ?? "").trim();
        if (!chave) continue;
        const { data, error } = await supabase.functions.invoke("store-api-key", { body: { service_name: c.service, api_key: chave, label: c.service } });
        if (error) throw new Error((await erroDeFunction(error, `Falha ao salvar ${c.label}.`)).message);
        if (!data?.success) throw new Error(data?.error ?? `Falha ao salvar ${c.label}.`);
        if (typeof data.aviso === "string" && data.aviso.trim()) avisos.push(data.aviso);
      }
      return avisos;
    },
    onSuccess: (avisos) => {
      setValores({});
      queryClient.invalidateQueries({ queryKey: ["org-api-keys-lote", orgId] });
      queryClient.invalidateQueries({ queryKey: ["org-api-key", orgId] });
      // A lista de chaves no fim de Integrações também mostra a que acabou de entrar.
      queryClient.invalidateQueries({ queryKey: API_KEYS_REGISTRY_KEY });
      queryClient.invalidateQueries({ queryKey: ["voice-status", orgId] });
      toast.success(mensagemSalvo);
      // Chave guardada com ressalva (hoje, só a da Anthropic): a pessoa precisa ler.
      for (const aviso of avisos) toast.warning(aviso);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  return (
    <div className={s.parte}>
      <div className={s.grade} data-colunas={campos.length > 1 ? "2" : undefined}>
        {campos.map((c) => {
          const cadastrada = !!cadastradas?.[c.service];
          const comum = {
            id: `cred-${c.service}`,
            rotulo: c.label,
            value: valores[c.service] ?? "",
            onChange: (e: ChangeEvent<HTMLInputElement>) => setValores({ ...valores, [c.service]: e.target.value }),
            // O valor nunca volta para a tela: só se sabe que está guardado.
            placeholder: cadastrada ? "••••••••" : c.placeholder,
            dica: cadastrada ? "Cadastrada. Deixe vazio para manter." : undefined,
            autoComplete: "off",
            "data-testid": `${testIdPrefix}-${c.service}`,
          };
          return c.secreto ? (
            <CampoSenha key={c.service} {...comum} rotuloMostrar={`Mostrar ${c.label}`} rotuloOcultar={`Ocultar ${c.label}`} />
          ) : (
            <Campo key={c.service} {...comum} />
          );
        })}
      </div>
      <div className={s.acoes}>
        <Botao
          variante="contorno"
          tamanho="compacto"
          onClick={() => salvar.mutate()}
          disabled={!algumPreenchido}
          carregando={salvar.isPending}
          data-testid={`${testIdPrefix}-salvar`}
        >
          Salvar credenciais
        </Botao>
      </div>
    </div>
  );
}
