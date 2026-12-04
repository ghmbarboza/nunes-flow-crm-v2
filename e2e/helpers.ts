import { readFileSync } from "node:fs";
import { expect, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import { supabaseCtx } from "./utils/supabase";
import { conferirMarcaE2E, rodarTodos } from "./utils/limpeza";

/**
 * Lê uma credencial do ambiente e, se não achar, do `.env` da raiz.
 *
 * O `.env` está no `.gitignore` (linhas 36-37), então ler dali não versiona
 * nada — a regra que importa continua valendo: segredo nenhum entra no repo.
 *
 * O fallback existe porque exportar a variável no shell não sobrevive entre
 * invocações: cada `npm run` sobe um processo novo, e a auditoria são quatro
 * execuções separadas. Sem isso, o login e2e falhava antes da primeira varredura
 * e o run inteiro morria no setup.
 *
 * A precedência é ambiente primeiro: CI define a variável de verdade e não deve
 * ser sobreposto por um `.env` que por acaso exista na máquina.
 *
 * `.env.local` vem antes de `.env` porque só ele serve para segredo de verdade:
 * o `.env` deste projeto é RASTREADO pelo git (só tem chaves publicáveis do
 * Supabase), e o `.gitignore` não protege arquivo já versionado. E2E_PASSWORD e
 * SUPABASE_SERVICE_ROLE_KEY pertencem ao `.env.local`, que casa com a regra
 * `.env.*` do ignore e nunca foi rastreado.
 */
export function credencial(...chaves: string[]): string | undefined {
  for (const chave of chaves) {
    const doAmbiente = process.env[chave];
    if (doAmbiente) return doAmbiente;
  }
  for (const arquivo of [".env.local", ".env"]) {
    let env = "";
    try {
      env = readFileSync(arquivo, "utf8");
    } catch {
      continue;                       // arquivo ausente é caso normal, não erro
    }
    for (const chave of chaves) {
      const linha = env.split(/\r?\n/).find((l) => l.startsWith(`${chave}=`));
      const valor = linha?.slice(chave.length + 1).trim().replace(/^["']|["']$/g, "");
      if (valor) return valor;
    }
  }
  return undefined;
}

/**
 * Nome único por execução.
 *
 * A suíte roda contra o backend real e serial, então os registros de um run
 * ficam no banco. Sufixo de timestamp + aleatório evita colisão entre runs e
 * permite buscar exatamente o registro deste teste, sem depender de ordenação
 * ou paginação da lista.
 */
export function uniqueName(prefix: string): string {
  return `${prefix} E2E ${Date.now()}${Math.floor(Math.random() * 1000)}`;
}

/** Vai para uma rota e espera o H1 da página, que é o sinal de que montou. */
export async function gotoPage(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
}

/**
 * Falha se a página tiver renderizado um estado de erro.
 *
 * Usado nos testes de "abre sem erro": sem isso, uma tela que monta o cabeçalho
 * e quebra no corpo passaria despercebida, porque o H1 estaria lá.
 */
export async function expectNoErrorState(page: Page) {
  await expect(page.getByTestId("error-state")).toHaveCount(0);
}

/** O que um spec criou pelo formulário de negócio, para o afterAll apagar. */
export interface CriadosNoNegocio {
  negocios: string[];
  contatos: string[];
  empresas: string[];
}

export function criadosNoNegocio(): CriadosNoNegocio {
  return { negocios: [], contatos: [], empresas: [] };
}

/**
 * Preenche contato e empresa do formulário de negócio criando os dois pelo
 * próprio campo, com a marca "E2E" no nome. A empresa vem antes, para o
 * contato nascer ligado a ela. Sem o campo de empresa (org B2C), só o contato.
 */
export async function criarVinculosNoNegocio(page: Page, dialog: Locator, criados: CriadosNoNegocio) {
  const contato = dialog.getByTestId("deal-contact");
  await expect(contato).toBeVisible();
  // O "Criar negócio" só libera depois que a org carrega: aí o campo de empresa já se decidiu.
  await expect(dialog.getByTestId("deal-submit")).toBeEnabled();

  const campoEmpresa = dialog.getByTestId("deal-company");
  if (await campoEmpresa.count()) {
    const empresa = uniqueName("Empresa");
    criados.empresas.push(empresa);
    await campoEmpresa.click();
    await page.getByTestId("deal-company-busca").fill(empresa);
    await page.getByRole("option", { name: `Criar empresa “${empresa}”` }).click();
    await expect(campoEmpresa).toContainText(empresa);
  }

  const nome = uniqueName("Contato");
  criados.contatos.push(nome);
  await contato.click();
  await page.getByTestId("deal-contact-busca").fill(nome);
  await page.getByRole("option", { name: `Criar contato “${nome}”` }).click();
  await expect(contato).toContainText(nome);
}

/**
 * Apaga o que o spec criou: negócios, depois contatos e empresas (as chaves
 * dos negócios apontam para eles). Sempre pela org da sessão e pelo nome exato.
 * Recusa tudo se algum nome vier sem a marca "E2E", e não para no primeiro erro.
 */
export async function apagarCriadosNoNegocio(browser: Browser, testInfo: TestInfo, criados: CriadosNoNegocio) {
  const nomes = [...criados.negocios, ...criados.contatos, ...criados.empresas];
  if (!nomes.length) return;
  conferirMarcaE2E(nomes);
  // A sessão e o endereço do projeto, como o `page` dos testes recebe.
  const { baseURL, storageState } = testInfo.project.use;
  const context = await browser.newContext({ storageState, baseURL });
  const page = await context.newPage();
  try {
    const ctx = await supabaseCtx(page);
    const headers = { apikey: ctx.apikey, Authorization: ctx.authorization };
    const apagar = (tabela: string, filtro: string) => async () => {
      const r = await page.request.delete(`${ctx.base}/rest/v1/${tabela}?org_id=eq.${ctx.orgId}&${filtro}`, { headers });
      if (!r.ok()) throw new Error(`Limpeza de ${tabela} (${filtro}) falhou: ${r.status()} ${await r.text()}`);
    };
    const enc = encodeURIComponent;
    await rodarTodos([
      ...criados.negocios.map((titulo) => apagar("deals", `title=eq.${enc(titulo)}`)),
      ...criados.contatos.map((nome) => {
        // O campo grava a 1ª palavra em first_name e o resto em last_name.
        const [primeiro, ...resto] = nome.split(" ");
        return apagar("contacts", `first_name=eq.${enc(primeiro)}&last_name=eq.${enc(resto.join(" "))}`);
      }),
      ...criados.empresas.map((nome) => apagar("companies", `name=eq.${enc(nome)}`)),
    ]);
  } finally {
    await context.close();
  }
}
