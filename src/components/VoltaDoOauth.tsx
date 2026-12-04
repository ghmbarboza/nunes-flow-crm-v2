import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import {
  MSG_CALENDARIO_CONECTADO, MSG_CONECTANDO, MSG_ENTRE, MSG_FALHA_CALENDARIO, MSG_FALHA_GMAIL, MSG_GMAIL_CANCELADO, MSG_GMAIL_CONECTADO,
  lerVoltaDoOauth, semParametrosDaVolta,
} from "@/lib/voltaDoOauth";

const CONFIG = {
  gmail: { funcao: "gmail-oauth-callback", sucesso: MSG_GMAIL_CONECTADO, falha: MSG_FALHA_GMAIL, leitura: ["email-connection"] },
  calendario: { funcao: "calendar-oauth-callback", sucesso: MSG_CALENDARIO_CONECTADO, falha: MSG_FALHA_CALENDARIO, leitura: ["calendar-status"] },
} as const;

async function finalizar(tipo: keyof typeof CONFIG, code: string, state: string, queryClient: QueryClient) {
  const cfg = CONFIG[tipo];
  const aviso = toast.loading(MSG_CONECTANDO);
  try {
    const { data, error } = await supabase.functions.invoke(cfg.funcao, { body: { action: "finalizar", code, state } });
    if (error) throw await erroDeFunction(error, cfg.falha);
    if (data?.ok !== true) throw new Error(typeof data?.error === "string" && data.error ? data.error : cfg.falha);
    toast.success(cfg.sucesso, { id: aviso });
  } catch (e) {
    toast.error(e instanceof Error && e.message ? e.message : cfg.falha, { id: aviso });
  } finally {
    void queryClient.invalidateQueries({ queryKey: [...cfg.leitura] });
  }
}

/**
 * A volta do Google (Gmail) e do Nylas (calendário) chega com `code` e `state`
 * no endereço (SEG-9). Montado uma vez acima das rotas: termina a conexão com
 * a sessão de quem está aqui, que o servidor confere ser a de quem começou.
 * O code vale uma vez: os parâmetros saem do endereço antes da chamada.
 */
export function VoltaDoOauth() {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tratada = useRef<string | null>(null);

  useEffect(() => {
    const volta = lerVoltaDoOauth(location.search);
    // Esperando o login carregar, espera: sem isso, quem está logado leria "entre de novo".
    if (!volta || isLoading) return;
    const chave = volta.tipo === "gmail_cancelado" ? location.search : `${volta.tipo}:${volta.code}`;
    if (tratada.current === chave) return;
    tratada.current = chave;
    navigate({ pathname: location.pathname, search: semParametrosDaVolta(location.search), hash: location.hash }, { replace: true });

    if (volta.tipo === "gmail_cancelado") {
      toast.error(MSG_GMAIL_CANCELADO);
      return;
    }
    // Sessão caída ou outro navegador: nada é chamado, nada é gravado.
    if (!user) {
      toast.error(MSG_ENTRE);
      return;
    }
    void finalizar(volta.tipo, volta.code, volta.state, queryClient);
  }, [location.pathname, location.search, location.hash, isLoading, user, navigate, queryClient]);

  return null;
}
