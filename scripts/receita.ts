// Linha de comando das Receitas (RECEITAS.md), usada pela skill gerar-receita e
// por quem escreve receita à mão. Roda com o vite-node que já vem com o vitest:
//
//   npx vite-node scripts/receita.ts validar <receita.json>
//   npx vite-node scripts/receita.ts previa  <receita.json> [evento]
//
// validar: passa a receita pelo mesmo validador do webhook-dispatcher e lista
//          cada erro (sai com código 1 se houver algum).
// previa:  monta as requisições do evento de teste sem enviar nada, igual ao
//          botão "Validar e pré-visualizar" da tela. Com [evento], usa os mesmos
//          dados de teste para outro evento da receita.
//
// Nada aqui lê o Vault nem chama a ferramenta: o Testar de verdade é na tela.
import { readFileSync } from "node:fs";
import jsonata from "jsonata";
import {
  type Avaliador, type Receita, envelopeDeTeste, preverEntrega, registrarFuncoes, validarReceita,
} from "../supabase/functions/_shared/receita";

const avaliar: Avaliador = async (expressao, contexto) => {
  const e = jsonata(expressao);
  registrarFuncoes(e);
  return await e.evaluate(contexto);
};

function uso(): never {
  console.error("uso:\n  npx vite-node scripts/receita.ts validar <receita.json>\n  npx vite-node scripts/receita.ts previa <receita.json> [evento]");
  process.exit(2);
}

function ler(caminho: string): unknown {
  let texto: string;
  try { texto = readFileSync(caminho, "utf8"); } catch { console.error(`Não achei o arquivo ${caminho}.`); process.exit(2); }
  try { return JSON.parse(texto); } catch (e) { console.error(`${caminho} não é JSON válido: ${e instanceof Error ? e.message : String(e)}`); process.exit(1); }
}

function validar(caminho: string): Receita {
  const r = validarReceita(ler(caminho));
  if (r.ok === false) {
    console.error(`Receita inválida (${r.erros.length} ${r.erros.length === 1 ? "erro" : "erros"}):`);
    for (const erro of r.erros) console.error(`  - ${erro}`);
    process.exit(1);
  }
  return r.receita;
}

async function previa(receita: Receita, evento?: string) {
  const envelope = { ...envelopeDeTeste(receita, "org-previa", "previa"), event: evento ?? receita.teste.evento };
  if (!(envelope.event in receita.eventos)) {
    console.error(`A receita não tem passos para "${envelope.event}". Eventos: ${Object.keys(receita.eventos).join(", ")}.`);
    process.exit(1);
  }
  const p = await preverEntrega(receita, envelope, { avaliar });
  if (p.ok === false) { console.error(`Prévia falhou: ${p.erro}`); process.exit(1); }
  console.log(`Receita "${receita.nome}" · evento ${p.evento} · ${p.autenticacao}`);
  console.log(`${p.passos.length} ${p.passos.length === 1 ? "passo" : "passos"}:\n`);
  p.passos.forEach((passo, i) => {
    console.log(`${i + 1}. ${passo.id}${passo.quando ? `  (quando: ${passo.quando})` : ""}`);
    console.log(`   ${passo.metodo} ${passo.url || "(URL não montada)"}`);
    for (const [k, v] of Object.entries(passo.headers)) console.log(`   ${k}: ${v}`);
    if (passo.corpo) console.log(`   corpo: ${passo.corpo}`);
    if (passo.observacao) console.log(`   ! ${passo.observacao}`);
    console.log();
  });
}

const [comando, caminho, evento] = process.argv.slice(2);
if (!comando || !caminho) uso();
if (comando === "validar") {
  const receita = validar(caminho);
  const eventos = Object.entries(receita.eventos).map(([e, passos]) => `${e} (${passos.length})`).join(", ");
  console.log(`Receita válida: "${receita.nome}" · auth ${receita.auth.tipo} · eventos: ${eventos}`);
} else if (comando === "previa") {
  await previa(validar(caminho), evento);
} else {
  uso();
}
