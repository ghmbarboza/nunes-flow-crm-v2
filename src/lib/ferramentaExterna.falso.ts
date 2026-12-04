/**
 * Só para testes: uma `ferramentas_da_empresa` em memória, com a interface do
 * cliente do Supabase que src/lib/ferramentaExterna.ts usa (select, eq, order,
 * maybeSingle, insert, update). Imita a migration
 * supabase/migrations/20261107000000_conexoes_dos_sistemas.sql, no INSERT e no
 * UPDATE:
 * - `nome_normalizado` (minúsculas, espaços juntados, sem pontas; nulo quando o
 *   nome é nulo), único por org só quando não é nulo (várias linhas sem nome);
 * - único `(org_id, sistema)` quando há sistema; uma linha `onboarding` por org;
 * - `origem` obrigatória (sem ela, 23502); nome só de espaços, status, origem ou
 *   sistema fora do formato: 23514;
 * - o gatilho: `conectada` sem destino vira `desconectada`; com `destinos`
 *   preenchido, destino que não é da org dá 23514.
 * O `select` devolve a linha inteira e, além dela, cada `apelido:coluna->>chave`
 * pedido, em texto ou nulo, como o PostgREST (`passo:jornada->>passo`).
 * E o erro de tabela ausente (PGRST205). Cada consulta responde depois (numa
 * microtarefa), como a rede, também com relógio falso. O que volta é cópia:
 * mudar `banco.linhas` depois não muda o que o código já leu.
 *
 * Uso: `vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => falso.from(t) } }))`.
 */

type Linha = Record<string, unknown> & { id: string; org_id: string; nome: string | null; origem: string; status: string; created_at: string };

export interface Chamada {
  op: "select" | "insert" | "update";
  filtros: Record<string, unknown>;
  valores?: Record<string, unknown>;
  /** As colunas pedidas na leitura, como vieram no `select` (só nas leituras). */
  colunas?: string;
}

export interface BancoFalso {
  linhas: Linha[];
  chamadas: Chamada[];
  /** A migration não chegou: toda consulta responde PGRST205. */
  semTabela: boolean;
  /** Erro em toda leitura (rede, permissão). */
  erroNaLeitura: { code?: string; message: string } | null;
  /** Erro em todo INSERT que não seja de índice único (rede, RLS de membro). */
  erroNoInsert: { code?: string; message: string } | null;
  /** Quantos INSERTs falham com `erroNoInsert` antes de a rede voltar (null: todos). */
  vezesComErroNoInsert: number | null;
  /** UPDATE sob RLS de quem não é admin: não muda nada e devolve `[]`, sem erro. */
  updateSemLinhas: boolean;
  /** Os destinos de webhook (`id` → `org_id`). Nulo: o gatilho não confere a org do destino. */
  destinos: Record<string, string> | null;
  /**
   * Segura a resposta da PRÓXIMA leitura até a promessa resolver: a leitura tira a
   * foto na hora (como o banco faria) e só responde depois. Serve para provar que
   * uma leitura velha não desfaz uma escrita que terminou antes dela.
   */
  segurarProximaLeitura: Promise<void> | null;
  /**
   * Roda logo antes da PRÓXIMA escrita (INSERT ou UPDATE): outra aba mudando o
   * banco entre a leitura e a escrita de quem está sendo testado.
   */
  antesDaProximaEscrita: (() => void) | null;
  from: (tabela: string) => unknown;
  limpar: () => void;
}

/** Igual à coluna gerada do banco: nulo quando o nome é nulo. */
export const normalizado = (nome: unknown): string | null =>
  nome == null ? null : String(nome).replace(/\s+/g, " ").trim().toLowerCase();

const STATUS = ["a_conectar", "conectando", "conectada", "dispensada", "desconectada"];
const ORIGENS = ["onboarding", "studio", "conversa", "manual"];

type Erro = { code: string; message: string };
const erro = (code: string, message: string): Erro => ({ code, message });

/** As checks da tabela e o gatilho "antes de gravar". Muda `l` (o gatilho) e devolve o erro, se houver. */
function conferirLinha(l: Linha, destinos: Record<string, string> | null, destinoMudou: boolean): Erro | null {
  if (l.origem == null) return erro("23502", 'null value in column "origem" violates not-null constraint');
  if (!ORIGENS.includes(l.origem)) return erro("23514", "ferramentas_da_empresa_origem_check");
  if (!STATUS.includes(l.status)) return erro("23514", "ferramentas_da_empresa_status_check");
  if (l.nome != null && (!/\S/.test(l.nome) || (normalizado(l.nome) ?? "").length > 80)) return erro("23514", "ferramentas_da_empresa_nome_check");
  const sistema = l.sistema as string | null | undefined;
  if (sistema != null && !/^[a-z0-9_]{2,40}$/.test(sistema)) return erro("23514", "ferramentas_da_empresa_sistema_check");
  const destino = l.webhook_endpoint_id as string | null;
  if (destinoMudou && destino && destinos && destinos[destino] !== l.org_id) {
    return erro("23514", `O destino de webhook ${destino} não é desta organização.`);
  }
  if (l.status === "conectada" && !destino) l.status = "desconectada";
  return null;
}

/** Os índices únicos: `l` contra as outras linhas. */
function conflita(l: Linha, outras: Linha[]): boolean {
  return outras.some((o) => o.org_id === l.org_id && (
    (normalizado(o.nome) !== null && normalizado(o.nome) === normalizado(l.nome))
    || (o.sistema != null && o.sistema === l.sistema)
    || (o.origem === "onboarding" && l.origem === "onboarding")
  ));
}

export function criarBancoFalso(): BancoFalso {
  let seq = 0;
  const banco: BancoFalso = {
    linhas: [],
    chamadas: [],
    semTabela: false,
    erroNaLeitura: null,
    erroNoInsert: null,
    vezesComErroNoInsert: null,
    updateSemLinhas: false,
    destinos: null,
    segurarProximaLeitura: null,
    antesDaProximaEscrita: null,
    limpar() {
      banco.linhas = [];
      banco.chamadas = [];
      banco.semTabela = false;
      banco.erroNaLeitura = null;
      banco.erroNoInsert = null;
      banco.vezesComErroNoInsert = null;
      banco.updateSemLinhas = false;
      banco.destinos = null;
      banco.segurarProximaLeitura = null;
      banco.antesDaProximaEscrita = null;
      seq = 0;
    },
    from(tabela: string) {
      if (tabela !== "ferramentas_da_empresa") throw new Error(`tabela inesperada: ${tabela}`);
      let op: Chamada["op"] = "select";
      let valores: Record<string, unknown> | undefined;
      let devolver = false;
      let unica = false;
      let colunas = "";
      const filtros: Record<string, unknown> = {};

      /** As colunas `apelido:coluna->>chave` do select: o `->>` do Postgres devolve texto (ou nulo). */
      const projetar = (l: Linha): Linha => {
        for (const [, apelido, coluna, chave] of colunas.matchAll(/(\w+):(\w+)->>(\w+)/g)) {
          const valor = (l[coluna] as Record<string, unknown> | null | undefined)?.[chave];
          l[apelido] = valor == null ? null : typeof valor === "string" ? valor : JSON.stringify(valor);
        }
        return l;
      };

      const executar = () => {
        banco.chamadas.push({ op, filtros: { ...filtros }, valores: valores ? { ...valores } : undefined, ...(op === "select" ? { colunas } : {}) });
        if (banco.semTabela) {
          return { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.ferramentas_da_empresa' in the schema cache" } };
        }
        const casa = (l: Linha) =>
          Object.entries(filtros).every(([k, v]) => (k === "nome_normalizado" ? v != null && normalizado(l.nome) === v : (l[k] ?? null) === v));
        if (op === "select") {
          if (banco.erroNaLeitura) return { data: null, error: banco.erroNaLeitura };
          const achadas = structuredClone(banco.linhas.filter(casa).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))).map(projetar);
          if (unica) {
            if (achadas.length > 1) return { data: null, error: { code: "PGRST116", message: "mais de uma linha" } };
            return { data: achadas[0] ?? null, error: null };
          }
          return { data: achadas, error: null };
        }
        if (op === "insert") {
          if (banco.erroNoInsert) {
            const erro = banco.erroNoInsert;
            if (banco.vezesComErroNoInsert !== null && --banco.vezesComErroNoInsert <= 0) {
              banco.erroNoInsert = null;
              banco.vezesComErroNoInsert = null;
            }
            return { data: null, error: erro };
          }
          const nova = {
            tipo: "outro", sistema: null, status: "a_conectar", webhook_endpoint_id: null, nome: null, ...valores,
          } as unknown as Linha;
          const ruim = conferirLinha(nova, banco.destinos, true);
          if (ruim) return { data: null, error: ruim };
          if (conflita(nova, banco.linhas)) return { data: null, error: erro("23505", "duplicate key value violates unique constraint") };
          seq += 1;
          const linha = {
            ...nova,
            id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
            created_at: new Date(Date.UTC(2026, 10, 6, 12, 0, seq)).toISOString(),
            updated_at: new Date(Date.UTC(2026, 10, 6, 12, 0, seq)).toISOString(),
          };
          banco.linhas.push(linha);
          return { data: devolver ? [{ id: linha.id }] : null, error: null };
        }
        if (banco.updateSemLinhas) return { data: devolver ? [] : null, error: null };
        const alvo = banco.linhas.filter(casa);
        // Tudo ou nada, como uma instrução só: confere cada linha já com o gatilho antes de gravar.
        const novas: Linha[] = [];
        for (const l of alvo) {
          const nova = { ...l, ...valores } as Linha;
          const ruim = conferirLinha(nova, banco.destinos, nova.webhook_endpoint_id !== l.webhook_endpoint_id || nova.org_id !== l.org_id);
          if (ruim) return { data: null, error: ruim };
          if (conflita(nova, banco.linhas.filter((o) => o !== l))) return { data: null, error: erro("23505", "duplicate key value violates unique constraint") };
          novas.push(nova);
        }
        alvo.forEach((l, i) => Object.assign(l, novas[i], { updated_at: new Date(Date.UTC(2026, 10, 6, 13, 0, ++seq)).toISOString() }));
        return { data: devolver ? alvo.map((l) => ({ id: l.id })) : null, error: null };
      };

      const consulta = {
        select(c?: string) {
          if (op !== "select") devolver = true;
          else colunas = c ?? "";
          return consulta;
        },
        insert(v: Record<string, unknown>) { op = "insert"; valores = v; return consulta; },
        update(v: Record<string, unknown>) { op = "update"; valores = v; return consulta; },
        eq(k: string, v: unknown) { filtros[k] = v; return consulta; },
        order() { return consulta; },
        maybeSingle() { unica = true; return consulta; },
        then<T>(ok: (r: ReturnType<typeof executar>) => T, falha?: (e: unknown) => T) {
          const segurar = op === "select" ? banco.segurarProximaLeitura : null;
          if (segurar) {
            banco.segurarProximaLeitura = null;
            const foto = executar();
            return segurar.then(() => foto).then(ok, falha);
          }
          const antes = op !== "select" ? banco.antesDaProximaEscrita : null;
          if (antes) {
            banco.antesDaProximaEscrita = null;
            return Promise.resolve().then(() => { antes(); return executar(); }).then(ok, falha);
          }
          return Promise.resolve().then(executar).then(ok, falha);
        },
      };
      return consulta;
    },
  };
  return banco;
}

/**
 * O cliente de verdade com só `ferramentas_da_empresa` trocada pelo banco falso
 * (por padrão, sem a tabela: vale o localStorage). Para os testes de telas que
 * usam a ferramenta da empresa e não devem tentar a rede por ela.
 */
export function comBancoFalso<T extends object>(cliente: T, opcoes: { semTabela?: boolean; falso?: BancoFalso } = { semTabela: true }): T {
  // Com `falso`, o teste guarda o banco à mão e escolhe o estado dele (com ou sem a tabela).
  const falso = opcoes.falso ?? criarBancoFalso();
  if (!opcoes.falso) falso.semTabela = opcoes.semTabela ?? true;
  return new Proxy(cliente, {
    get(alvo, chave, receptor) {
      if (chave === "from") {
        return (tabela: string) =>
          tabela === "ferramentas_da_empresa" ? falso.from(tabela) : (alvo as unknown as { from: (t: string) => unknown }).from(tabela);
      }
      return Reflect.get(alvo, chave, receptor);
    },
  });
}
