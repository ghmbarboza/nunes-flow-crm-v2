import type { AnaliseStudio, DocumentoStudio, ResultadoCorrecao, ResultadoTesteStudio } from "@/hooks/useStudioIntegracao";
import type { PreviaReceita } from "@/hooks/useWebhooks";

/** As etapas do Studio, na ordem da trilha. */
export const ETAPAS = ["ferramenta", "documentacao", "receita", "segredos", "teste", "pronto"] as const;
export type Etapa = (typeof ETAPAS)[number];

export const ROTULO_DA_ETAPA: Record<Etapa, string> = {
  ferramenta: "Ferramenta",
  documentacao: "Documentação",
  receita: "Receita",
  segredos: "Segredos",
  teste: "Teste",
  pronto: "Pronto",
};

export interface EstadoStudio {
  etapa: Etapa;
  ferramenta: string;
  objetivo: string;
  eventos: string[];
  documentos: DocumentoStudio[];
  /** O que o agente devolveu na geração (cabe, análise, revisão). */
  geracao: { cabe: boolean; motivo: string | null; analise: AnaliseStudio; revisao: { problemas: string[]; aplicada: boolean } | null } | null;
  /** A receita atual: a gerada ou a última correção do agente. */
  receita: Record<string, unknown> | null;
  previa: PreviaReceita | null;
  segredosSalvos: string[];
  /** O destino criado (desativado) para o teste; vira ativo no fim. */
  endpointId: string | null;
  teste: ResultadoTesteStudio | null;
  correcao: ResultadoCorrecao | null;
  correcoes: number;
  ativa: boolean;
  /** A linha de `ferramentas_da_empresa` que trouxe a pessoa até aqui (`?ferramenta_id=`), ligada ao destino ao ativar. */
  ferramentaId: string | null;
}

export const ESTADO_INICIAL: EstadoStudio = {
  etapa: "ferramenta",
  ferramenta: "",
  objetivo: "",
  eventos: ["deal.won"],
  documentos: [],
  geracao: null,
  receita: null,
  previa: null,
  segredosSalvos: [],
  endpointId: null,
  teste: null,
  correcao: null,
  correcoes: 0,
  ativa: false,
  ferramentaId: null,
};

/** Os limites dos campos da etapa Ferramenta (EtapaFerramenta). */
export const LIMITE_FERRAMENTA = 80;
export const LIMITE_OBJETIVO = 1500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O `?ferramenta_id=` da busca, só se for um uuid. */
export function ferramentaIdDaBusca(busca: string): string | null {
  const id = (new URLSearchParams(busca).get("ferramenta_id") ?? "").trim();
  return UUID.test(id) ? id.toLowerCase() : null;
}

/**
 * O Studio aberto com `?ferramenta=…&objetivo=…` (o convite do canto, depois do
 * onboarding): o nome e o objetivo já vêm preenchidos, aparados e nos limites dos
 * campos, e "Negócio ganho" (`deal.won`) já vem marcado. `?ferramenta_id=` (uuid)
 * entra no estado para ligar a ferramenta ao destino quando a integração for
 * ativada. Sem ferramenta nem objetivo na busca, devolve null. Um rascunho da
 * mesma ferramenta que já passou da 1ª etapa continua de onde parou; qualquer
 * outro recomeça com o que veio na busca.
 */
export function estadoDaBusca(busca: string, rascunho: EstadoStudio | null): EstadoStudio | null {
  const params = new URLSearchParams(busca);
  const ferramenta = (params.get("ferramenta") ?? "").trim().slice(0, LIMITE_FERRAMENTA).trim();
  const objetivo = (params.get("objetivo") ?? "").trim().slice(0, LIMITE_OBJETIVO).trim();
  const ferramentaId = ferramentaIdDaBusca(busca);
  if (!ferramenta && !objetivo) return null;
  if (rascunho && rascunho.etapa !== "ferramenta" && ferramenta && rascunho.ferramenta.trim().toLowerCase() === ferramenta.toLowerCase()) {
    return ferramentaId && rascunho.ferramentaId !== ferramentaId ? { ...rascunho, ferramentaId } : rascunho;
  }
  const base = ESTADO_INICIAL;
  const eventos = base.eventos.includes("deal.won") ? base.eventos : [...base.eventos, "deal.won"];
  return { ...base, ferramenta, objetivo, eventos, ferramentaId };
}

const CHAVE_RASCUNHO = "via:studio-rascunho";

/** O rascunho vive na aba: recarregar não perde a documentação colada nem a receita. */
export function lerRascunho(): EstadoStudio | null {
  try {
    const bruto = sessionStorage.getItem(CHAVE_RASCUNHO);
    if (!bruto) return null;
    const r = JSON.parse(bruto) as Partial<EstadoStudio>;
    if (!r || typeof r !== "object" || !ETAPAS.includes(r.etapa as Etapa)) return null;
    const ferramentaId = typeof r.ferramentaId === "string" && UUID.test(r.ferramentaId) ? r.ferramentaId : null;
    return { ...ESTADO_INICIAL, ...r, ferramentaId };
  } catch {
    return null;
  }
}

export function guardarRascunho(estado: EstadoStudio): void {
  try {
    if (estado.ativa || (estado.etapa === "ferramenta" && !estado.ferramenta && !estado.objetivo)) {
      sessionStorage.removeItem(CHAVE_RASCUNHO);
      return;
    }
    sessionStorage.setItem(CHAVE_RASCUNHO, JSON.stringify(estado));
  } catch {
    /* sem sessionStorage (modo privado): segue sem rascunho */
  }
}

export function limparRascunho(): void {
  try { sessionStorage.removeItem(CHAVE_RASCUNHO); } catch { /* idem */ }
}

/** A autenticação da receita, em uma frase. */
export function descreverAutenticacao(receita: Record<string, unknown> | null): string {
  const auth = receita?.auth as Record<string, unknown> | undefined;
  if (!auth || typeof auth !== "object") return "autenticação não definida";
  const segredo = typeof auth.segredo === "string" ? auth.segredo : "";
  switch (auth.tipo) {
    case "nenhuma": return "sem autenticação (a ferramenta valida de outro jeito)";
    case "api_key": return `chave de API no ${auth.em === "query" ? "parâmetro" : "header"} ${String(auth.nome ?? "")} (segredo: ${segredo})`;
    case "bearer": return `token Bearer (segredo: ${segredo})`;
    case "basic": return `usuário e senha (segredo: ${segredo})`;
    case "oauth2_client_credentials": return `OAuth2 client credentials (segredo: ${segredo})`;
    case "oauth2_refresh": return `OAuth2 com refresh token (segredo: ${segredo})`;
    case "conexao": return "credenciais de uma conexão já feita";
    default: return String(auth.tipo ?? "autenticação não definida");
  }
}

/** Quantos passos a receita tem, somando os eventos. */
export function totalDePassos(receita: Record<string, unknown> | null): number {
  const eventos = receita?.eventos as Record<string, unknown[]> | undefined;
  if (!eventos || typeof eventos !== "object") return 0;
  return Object.values(eventos).reduce((n, p) => n + (Array.isArray(p) ? p.length : 0), 0);
}

/** O que colar no Vault, por tipo de autenticação, quando o agente não explicou. */
export function dicaDoSegredo(tipo: string): string {
  switch (tipo) {
    case "api_key": return "A chave de API, do jeito que a ferramenta mostra.";
    case "bearer": return "O token de acesso (sem a palavra Bearer).";
    case "basic": return "usuario:senha, com os dois pontos no meio.";
    case "oauth2_client_credentials": return 'Um JSON: {"client_id":"…","client_secret":"…"}';
    case "oauth2_refresh": return 'Um JSON: {"client_id":"…","client_secret":"…","refresh_token":"…"}';
    default: return "O valor da credencial que a ferramenta fornece.";
  }
}

export function milCaracteres(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000)} mil caracteres` : `${n} caracteres`;
}
