// Gestor ERP: o ERP fictício do benchmark das Receitas (RECEITAS.md).
//
// É "a ferramenta do cliente" que só existe em documentação: a API está
// descrita em _shared/receitas/benchmark/gestor-erp/DOCUMENTACAO.md, do jeito
// que um cliente entregaria. O agente lê a documentação e escreve a receita;
// o hard smoke (e2e/hard/receitas.spec.ts) prova que a receita roda aqui de
// ponta a ponta. Caminho na sandbox: /gestor/v1/...
//
// A sandbox não tem estado próprio: o que "existe" no ERP é lido das capturas
// da sessão (integration_sandbox_captures). Por isso cliente criado passa a
// ser encontrado, id e número são sequenciais e pedido repetido dá 409.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

type Resposta = { status: number; body: unknown };
type Obj = Record<string, unknown>;

/** Cliente que o ambiente de testes já traz cadastrado (ver DOCUMENTACAO.md). */
const CLIENTE_EXEMPLO = {
  id: 4821,
  nome: "Loja Exemplo Ltda",
  cpf_cnpj: "12345678000195",
  email: "compras@lojaexemplo.com.br",
  telefone: "5548999990000",
  criado_em: "2026-01-10T12:00:00Z",
};

const PRIMEIRO_CLIENTE = 7000;
const PRIMEIRO_PEDIDO = 9000;

const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const minusculo = (v: unknown) => String(v ?? "").trim().toLowerCase();

interface Captura { body: Obj | null; headers: Obj | null; response_status: number }

async function capturasDe(admin: SupabaseClient, sessaoId: string, caminho: string): Promise<Captura[]> {
  const { data } = await admin
    .from("integration_sandbox_captures")
    .select("body, headers, response_status")
    .eq("session_id", sessaoId)
    .eq("method", "POST")
    .eq("path", caminho)
    .order("created_at");
  return (data ?? []) as Captura[];
}

/** Clientes criados nesta sessão, com o id que receberam na criação. */
async function clientesCriados(admin: SupabaseClient, sessaoId: string): Promise<Obj[]> {
  const criados = (await capturasDe(admin, sessaoId, "/gestor/v1/clientes")).filter((c) => c.response_status === 201);
  return criados.map((c, i) => ({
    id: PRIMEIRO_CLIENTE + i + 1,
    nome: c.body?.nome ?? null,
    cpf_cnpj: digitos(c.body?.cpf_cnpj) || null,
    email: c.body?.email ?? null,
    telefone: c.body?.telefone ?? null,
  }));
}

function invalido(campos: Record<string, string>): Resposta {
  return { status: 422, body: { erro: "campos inválidos", campos } };
}

export async function respostaGestor(
  caminho: string,
  metodo: string,
  query: URLSearchParams,
  headers: Headers,
  corpo: Obj | null,
  admin: SupabaseClient,
  sessaoId: string,
): Promise<Resposta | null> {
  if (!caminho.startsWith("/gestor/")) return null;
  const rota = caminho.replace(/^\/gestor\/v1/, "");
  if (rota === caminho) return { status: 404, body: { erro: "versão da API não encontrada; use /v1" } };

  if (!headers.get("x-api-key")?.trim()) {
    return { status: 401, body: { erro: "chave de API ausente ou inválida", dica: "envie o header X-Api-Key" } };
  }

  if (rota === "/ping" && metodo === "GET") {
    return { status: 200, body: { ok: true, ambiente: "testes" } };
  }

  if (rota === "/clientes" && metodo === "GET") {
    const doc = digitos(query.get("cpf_cnpj"));
    const email = minusculo(query.get("email"));
    if (!doc && !email) return { status: 400, body: { erro: "informe cpf_cnpj ou email" } };
    const todos = [CLIENTE_EXEMPLO as unknown as Obj, ...(await clientesCriados(admin, sessaoId))];
    const dados = todos.filter((c) => (doc && digitos(c.cpf_cnpj) === doc) || (email && minusculo(c.email) === email));
    return { status: 200, body: { dados, total: dados.length } };
  }

  if (rota === "/clientes" && metodo === "POST") {
    const campos: Record<string, string> = {};
    if (!String(corpo?.nome ?? "").trim()) campos.nome = "obrigatório";
    if (corpo?.cpf_cnpj && ![11, 14].includes(digitos(corpo.cpf_cnpj).length)) campos.cpf_cnpj = "CPF (11 dígitos) ou CNPJ (14 dígitos)";
    if (Object.keys(campos).length) return invalido(campos);
    const existentes = await clientesCriados(admin, sessaoId);
    return {
      status: 201,
      body: { id: PRIMEIRO_CLIENTE + existentes.length + 1, nome: corpo?.nome, criado_em: new Date().toISOString() },
    };
  }

  if (rota === "/pedidos" && metodo === "POST") {
    const itens = Array.isArray(corpo?.itens) ? (corpo!.itens as Obj[]) : [];
    const campos: Record<string, string> = {};
    if (!Number.isInteger(corpo?.cliente_id)) campos.cliente_id = "obrigatório (inteiro)";
    if (!itens.length) campos.itens = "informe pelo menos um item";
    itens.forEach((item, i) => {
      if (!String(item?.descricao ?? "").trim()) campos[`itens[${i}].descricao`] = "obrigatório";
      if (!(Number(item?.quantidade) > 0)) campos[`itens[${i}].quantidade`] = "maior que zero";
      if (!(Number(item?.valor_unitario) > 0)) campos[`itens[${i}].valor_unitario`] = "maior que zero (em reais)";
    });
    if (corpo?.data_emissao !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(corpo.data_emissao))) campos.data_emissao = "formato AAAA-MM-DD";
    if (Object.keys(campos).length) return invalido(campos);

    const anteriores = (await capturasDe(admin, sessaoId, "/gestor/v1/pedidos")).filter((c) => c.response_status === 201);
    const chave = headers.get("idempotency-key")?.trim();
    const externo = String(corpo?.numero_externo ?? "").trim();
    const repetido = anteriores.findIndex((c) =>
      (chave && String(c.headers?.["idempotency-key"] ?? "").trim() === chave) ||
      (externo && String(c.body?.numero_externo ?? "").trim() === externo));
    if (repetido >= 0) {
      const id = PRIMEIRO_PEDIDO + repetido + 1;
      return { status: 409, body: { erro: "pedido já existe", pedido: { id, numero: `PED-${String(id).padStart(6, "0")}` } } };
    }

    const id = PRIMEIRO_PEDIDO + anteriores.length + 1;
    const total = itens.reduce((s, item) => s + Number(item.quantidade) * Number(item.valor_unitario), 0);
    return {
      status: 201,
      body: { id, numero: `PED-${String(id).padStart(6, "0")}`, status: "aberto", total: Math.round(total * 100) / 100, criado_em: new Date().toISOString() },
    };
  }

  return { status: 404, body: { erro: `rota não encontrada: ${metodo} ${rota}` } };
}
