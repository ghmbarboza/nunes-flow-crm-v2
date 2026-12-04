import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";

/**
 * O contato do "Pedir ajuda" da conexão de sistemas ("Falar com o suporte do Flow CRM").
 * Cada cópia ajusta o seu em Configurações > Geral > Contato do suporte, que
 * grava `organizations.ajuda`. Sem contato válido na org, vale a constante
 * `AJUDA_VIVER_DE_IA` (a da Viver de IA, vazia até o PO mandar o número).
 * Enquanto o número estiver vazio, o botão não aparece.
 *
 * `whatsapp`: só dígitos, com o código do país (ex.: "5511999998888").
 * `horario`: como a pessoa lê ("de segunda a sexta, das 9h às 18h").
 */
export interface ContatoDaAjuda {
  whatsapp: string;
  horario: string;
}

export const AJUDA_VIVER_DE_IA: ContatoDaAjuda = { whatsapp: "", horario: "" };

/**
 * Com o código do país e o DDD: de 12 a 15 dígitos (o máximo do padrão
 * internacional). Menos que isso é número sem o código do país: "(11)
 * 99999-8888" viraria `wa.me/11999998888`, que abre um número de outro país.
 */
const WHATSAPP_VALIDO = /^\d{12,15}$/;
const WHATSAPP_MIN = 12;
export const HORARIO_MAX = 80;

export const MSG_WHATSAPP_INVALIDO = "Use só números, com o código do país e o DDD. De 12 a 15 dígitos.";
/** Número curto: quase sempre falta o código do país. */
export const MSG_WHATSAPP_SEM_PAIS = "Inclua o código do país (55 no Brasil) e o DDD.";
/** O horário sozinho não serve para nada: sem número, não grava (e não apaga o contato). */
export const MSG_HORARIO_SEM_WHATSAPP = "Preencha o WhatsApp para guardar o horário.";
export const MSG_AJUDA_NAO_GUARDOU = "Não consegui guardar o contato do suporte. Só quem administra a conta pode mudar.";

/**
 * O contato gravado na org, se for válido; senão null. O banco só garante que
 * é um objeto pequeno: o resto se confere aqui. Horário que não é texto ou
 * passa de 80 caracteres cai fora, mas o número continua valendo.
 */
export function ajudaDaOrgValida(ajudaDaOrg: unknown): ContatoDaAjuda | null {
  if (typeof ajudaDaOrg !== "object" || ajudaDaOrg === null || Array.isArray(ajudaDaOrg)) return null;
  const { whatsapp, horario } = ajudaDaOrg as { whatsapp?: unknown; horario?: unknown };
  if (typeof whatsapp !== "string" || !WHATSAPP_VALIDO.test(whatsapp)) return null;
  const h = typeof horario === "string" ? horario.trim() : "";
  return { whatsapp, horario: h.length <= HORARIO_MAX ? h : "" };
}

/** O contato da org quando for válido; senão o padrão do código. */
export function contatoDaAjuda(ajudaDaOrg: unknown): ContatoDaAjuda {
  return ajudaDaOrgValida(ajudaDaOrg) ?? AJUDA_VIVER_DE_IA;
}

/**
 * O que a tela de Configurações grava, a partir do que a pessoa digitou.
 * Aceita espaço, "+", parênteses, ponto e hífen no número (tira antes de
 * conferir); letra ou outro sinal é número inválido. Número só com dígitos e
 * curto demais pede o código do país. Número e horário vazios gravam null: aí
 * vale o contato padrão. Horário sem número é recusado (o horário sozinho não
 * serve para nada, e gravar null apagaria o contato).
 */
export function ajudaParaGravar(
  whatsapp: string,
  horario: string,
): { ok: true; ajuda: ContatoDaAjuda | null } | { ok: false; erro: string } {
  const numero = whatsapp.replace(/[\s()+.-]/g, "");
  if (!numero) return horario.trim() ? { ok: false, erro: MSG_HORARIO_SEM_WHATSAPP } : { ok: true, ajuda: null };
  if (/^\d+$/.test(numero) && numero.length < WHATSAPP_MIN) return { ok: false, erro: MSG_WHATSAPP_SEM_PAIS };
  if (!WHATSAPP_VALIDO.test(numero)) return { ok: false, erro: MSG_WHATSAPP_INVALIDO };
  return { ok: true, ajuda: { whatsapp: numero, horario: horario.trim().slice(0, HORARIO_MAX) } };
}

/** O link do WhatsApp com a mensagem já escrita; null enquanto o número não existir. */
export function linkDoWhatsAppDaAjuda(mensagem: string, contato: ContatoDaAjuda = AJUDA_VIVER_DE_IA): string | null {
  const numero = contato.whatsapp.replace(/\D/g, "");
  if (!numero) return null;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}

/**
 * A coluna `ajuda` chegou depois dos tipos gerados: a leitura e a gravação
 * usam o cliente sem os tipos do banco até o `types.ts` ser regenerado (ele
 * não se edita à mão). Ver DIVIDA_TECNICA.md.
 */
const cliente = () => supabase as unknown as SupabaseClient;

export const chaveDaAjuda = (orgId: string | null) => ["organization-ajuda", orgId] as const;

/**
 * O `organizations.ajuda` cru da org de quem está logado (null sem contato).
 * Se a leitura falhar (o banco ainda sem a coluna, por exemplo), fica null e
 * vale o contato padrão: a ajuda nunca derruba a tela.
 */
export function useAjudaDaOrg() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: chaveDaAjuda(orgId),
    enabled: !!orgId,
    retry: false,
    queryFn: async (): Promise<unknown> => {
      const { data, error } = await cliente().from("organizations").select("ajuda").eq("id", orgId!).maybeSingle();
      if (error) return null;
      return (data as { ajuda?: unknown } | null)?.ajuda ?? null;
    },
  });
}

/** O contato que o "Pedir ajuda" usa: o da org, ou o padrão do código. */
export function useContatoDaAjuda(): ContatoDaAjuda {
  const { data } = useAjudaDaOrg();
  return contatoDaAjuda(data);
}

/**
 * Grava o contato da org (null volta ao padrão). A regra de acesso deixa só o
 * admin gravar em `organizations`, e o UPDATE barrado não dá erro: volta 0
 * linhas. Por isso o `.select('id')` e o 0 tratado como falha.
 */
export async function gravarAjudaDaOrg(orgId: string, ajuda: ContatoDaAjuda | null): Promise<void> {
  const { data, error } = await cliente().from("organizations").update({ ajuda }).eq("id", orgId).select("id");
  if (error) throw new Error(MSG_AJUDA_NAO_GUARDOU);
  if (!Array.isArray(data) || data.length === 0) throw new Error(MSG_AJUDA_NAO_GUARDOU);
}
