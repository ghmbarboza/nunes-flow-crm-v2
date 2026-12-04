// Chamada a um destino que o admin cadastrou (webhook de saída e ERP): a
// mesma regra de rede das receitas (rede.ts). Só https, nunca rede interna
// (pelo texto e pelo DNS) e sem seguir redirecionamento, que poderia levar
// para dentro (achados SEG-8 e INT-11).
//
// Módulo puro: o fetch e o DNS entram por parâmetro; o vitest testa
// (src/lib/destinoDeSaida.test.ts).
import { conferirDns, conferirEndereco, type ResolverDns } from "./rede.ts";

export interface DepsDestino {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** `Deno.resolveDns`, quando o runtime tem; sem ele, o nome passa (rede.ts registra). */
  resolverDns?: ResolverDns | null;
  /** A integration-sandbox do projeto (e2e): passa sem conferência, como nas receitas. */
  urlLiberada?: string;
}

export type DestinoConferido =
  | { ok: true; url: string }
  /** `definitivo`: o próprio endereço cadastrado é recusado; tentar de novo não adianta. */
  | { ok: false; erro: string; definitivo: boolean };

export type ChamadaAoDestino =
  | { tipo: "resposta"; resp: Response }
  | { tipo: "redirecionado"; status: number; erro: string }
  | { tipo: "recusado"; erro: string; definitivo: boolean };

/** Começo de toda recusa pela regra de rede: "Ver o que foi enviado" usa para saber que nada saiu. */
export const PREFIXO_RECUSA = "Destino recusado.";

/** Sem o IP que o DNS devolveu: ele é detalhe da rede, não do cadastro. */
export const ERRO_REDE_INTERNA = `${PREFIXO_RECUSA} O endereço aponta para uma rede interna.`;

/** Desfecho do envio quando não houve resposta para ler (a fila de tentativas usa `definitivo`). */
export interface FalhaSemResposta {
  ok: false;
  status_code: number | null;
  resposta: null;
  erro: string;
  definitivo: boolean;
}

/**
 * Recusado: repassa o `definitivo` da recusa. Endereço recusado pelo texto
 * (http://, IP interno) não volta a tentar; o DNS pode mudar, então tenta.
 * Redirecionado: segue a fila normal, com o status do destino.
 */
export function falhaSemResposta(chamada: Exclude<ChamadaAoDestino, { tipo: "resposta" }>): FalhaSemResposta {
  if (chamada.tipo === "recusado") {
    return { ok: false, status_code: null, resposta: null, erro: chamada.erro, definitivo: chamada.definitivo };
  }
  return { ok: false, status_code: chamada.status, resposta: null, erro: chamada.erro, definitivo: false };
}

/**
 * Erro do `fetch` em português. A mensagem crua do runtime descreve a rede
 * (porta fechada, IP), então fica só no log de quem chama.
 */
export function erroDeRede(err: unknown, timeoutMs: number): string {
  const msg = err instanceof Error ? err.message : String(err);
  return /timed? ?out|abort/i.test(msg)
    ? `O destino não respondeu em ${timeoutMs / 1000} s`
    : "Falha de rede ao chamar o destino";
}

/** A entrega foi recusada pela regra de rede: nada saiu para o destino. */
export function recusadaPelaRede(ultimoErro: string | null | undefined): boolean {
  return typeof ultimoErro === "string" && ultimoErro.startsWith(PREFIXO_RECUSA);
}

/** Compara depois de normalizar: `integration-sandbox/../outra` sai do prefixo. */
export function dentroDaLiberada(url: string, urlLiberada?: string): boolean {
  if (!urlLiberada) return false;
  try {
    return new URL(String(url).trim()).href.startsWith(new URL(urlLiberada).href);
  } catch {
    return false;
  }
}

/** Confere o endereço pelo texto e pelo DNS, sem chamar o destino. */
export async function conferirDestino(url: string, deps: Pick<DepsDestino, "resolverDns" | "urlLiberada">): Promise<DestinoConferido> {
  if (dentroDaLiberada(url, deps.urlLiberada)) return { ok: true, url: new URL(String(url).trim()).href };
  const conferido = conferirEndereco(url);
  if (conferido.ok === false) return { ok: false, erro: `${PREFIXO_RECUSA} ${conferido.erro}`, definitivo: true };
  const dns = await conferirDns(conferido.url.hostname, deps.resolverDns);
  if (dns.ok === false) {
    console.warn(`[destino] ${dns.erro}`);
    // O DNS pode mudar: não marca como definitivo.
    return { ok: false, erro: ERRO_REDE_INTERNA, definitivo: false };
  }
  return { ok: true, url: conferido.url.href };
}

/**
 * Confere o destino e só então chama, com `redirect: "manual"`. Destino
 * recusado não chama a rede. Redirecionamento não é seguido: o Location
 * poderia apontar para a rede interna. Erro de rede do `fetch` passa como está.
 */
export async function chamarDestino(url: string, init: RequestInit, deps: DepsDestino): Promise<ChamadaAoDestino> {
  const conferido = await conferirDestino(url, deps);
  if (conferido.ok === false) return { tipo: "recusado", erro: conferido.erro, definitivo: conferido.definitivo };
  const resp = await deps.fetch(conferido.url, { ...init, redirect: "manual" });
  if (resp.status >= 300 && resp.status < 400 && resp.headers?.get?.("location")) {
    await resp.body?.cancel?.().catch(() => {});
    return {
      tipo: "redirecionado",
      status: resp.status,
      erro: `O destino respondeu com redirecionamento (HTTP ${resp.status}). Cadastre o endereço final, que responde sem redirecionar.`,
    };
  }
  return { tipo: "resposta", resp };
}
