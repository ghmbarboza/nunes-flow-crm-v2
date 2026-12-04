/**
 * Servidor falso da conversa de conectar o sistema, para os testes: cada
 * serviço é um `vi.fn` com uma resposta padrão que dá certo. O teste troca a
 * resposta do que quiser (`s.conferir.mockResolvedValueOnce(...)`).
 */
import { vi } from "vitest";
import { GANHOS_FAZER, GANHOS_VER, comSistema } from "@/lib/sistemas";
import type { LinhaConexao, ServicosConexao } from "./servicos";

export const ID_FALSO = "abcdef12-3456-7890-abcd-ef1234567890";

export const RECEITA_FALSA = { versao: 1, base_url: "https://api.exemplo.com.br", auth: { tipo: "bearer", segredo: "conexao_abcdef12" }, leituras: { clientes: {} } };

/** O que o servidor aprova junto da receita falsa (guarda do domínio). */
export const DOMINIO_FALSO = { hosts: ["api.exemplo.com.br"], assinatura: "assinatura-falsa" };
/** O que ele aprova junto da receita corrigida. */
export const DOMINIO_CORRIGIDO = { hosts: ["api.exemplo.com.br"], assinatura: "assinatura-corrigida" };

/** A análise que `integration-studio analisar` devolveria para o sistema. */
export function analiseFalsa(sistema: string, opcoes: { fazer?: string[]; chave?: { modo: "chave" | "autorizacao"; nome_no_sistema: string; passos: string[]; campos?: { nome: string; rotulo: string }[]; plano?: string } } = {}) {
  // A spec tira "lançar a venda" do Omie e do Bling na entrega 1.
  const fazer = opcoes.fazer ?? (/^(omie|bling)$/i.test(sistema) ? ["cadastrar_cliente"] : ["lancar_venda", "cadastrar_cliente"]);
  return {
    ok: true as const,
    receita: RECEITA_FALSA,
    ganhos: {
      ver: GANHOS_VER.filter((g) => g.pronto).map((g) => ({ area: g.area, titulo: g.titulo, dados: g.dados, exemplo: g.exemplo, marcado: true })),
      fazer: GANHOS_FAZER.filter((g) => fazer.includes(g.acao)).map((g) => ({ acao: g.acao, titulo: comSistema(g.titulo, sistema), exemplo: g.exemplo ? comSistema(g.exemplo, sistema) : undefined, marcado: g.marcado })),
      nao_libera: [{ titulo: "Notas fiscais", motivo: `O manual do ${sistema} não mostra como outros programas veem as notas.`, o_que_fazer: `Se você precisar delas, eu escrevo a mensagem para o suporte do ${sistema}.` }],
    },
    chave: opcoes.chave ?? { modo: "chave" as const, nome_no_sistema: "Token", passos: [] },
    host: "api.exemplo.com.br",
    ...DOMINIO_FALSO,
  };
}

type S = ServicosConexao;

export function servicosFalsos(linha: LinhaConexao | null = null) {
  const s = {
    carregar: vi.fn<S["carregar"]>(async () => linha),
    garantirLinha: vi.fn<S["garantirLinha"]>(async () => ({ id: ID_FALSO, conectada: null })),
    gravarLinha: vi.fn<S["gravarLinha"]>(async () => {}),
    analisar: vi.fn<S["analisar"]>(async (p) => analiseFalsa(p.sistema_nome)),
    procurarManual: vi.fn<S["procurarManual"]>(async () => ({ ok: true as const, encontrado: false, documentos: [] })),
    corrigir: vi.fn<S["corrigir"]>(async () => ({ receita: { ...RECEITA_FALSA, corrigida: true }, ...DOMINIO_CORRIGIDO })),
    preparar: vi.fn<S["preparar"]>(async () => ({ webhook_endpoint_id: "destino-1" })),
    conferir: vi.fn<S["conferir"]>(async () => ({
      ok: true as const,
      areas: {
        clientes: { total: 1240, amostra: { nome: "Maria Souza", criado_em: "2026-11-05T15:00:00Z", mais_recente: true } },
        produtos: { total: 312, amostra: null, com_estoque: true },
      },
    })),
    ativar: vi.fn<S["ativar"]>(async () => {}),
    desconectar: vi.fn<S["desconectar"]>(async () => {}),
    iniciarAutorizacao: vi.fn<S["iniciarAutorizacao"]>(async () => ({ url: "https://www.bling.com.br/Api/v3/oauth/authorize?state=x" })),
    finalizarAutorizacao: vi.fn<S["finalizarAutorizacao"]>(async () => ({ ok: true as const })),
    guardarChave: vi.fn<S["guardarChave"]>(async () => {}),
    irPara: vi.fn<S["irPara"]>(),
  };
  return s;
}

/** Tudo o que foi gravado na coluna `jornada`, em texto (para procurar a chave). */
export function jornadasGravadas(s: ReturnType<typeof servicosFalsos>): string {
  return s.gravarLinha.mock.calls.map((c) => JSON.stringify(c[1])).join("\n");
}
