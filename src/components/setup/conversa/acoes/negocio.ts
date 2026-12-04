import { BUSINESS_SECTORS } from "@/hooks/useSetup";
import type { RoteiroDeAcao } from "../dialogo";
import { interpretarEscolha, normalizar, type Opcao } from "../interpretar";
import { nomeDaEmpresa, OPCOES_DE_SETOR, PALAVRAS_DO_TOM } from "../roteiro";
import type { PerfilDoNegocio } from "../servicos";
import { mensagemDe } from "./comum";

const EXEMPLO = "Ex.: Somos a Clínica Sorriso, em Campinas. Fazemos implantes e ortodontia para adultos que adiaram o tratamento por medo ou por preço.";

const ROTULO_DO_SETOR = Object.fromEntries(BUSINESS_SECTORS.map((s) => [s.value, s.label.toLowerCase()]));
const MODELO_EM_PALAVRAS: Record<string, string> = { b2b: "para empresas", b2c: "para pessoas", b2b2c: "para empresas que atendem pessoas", mixed: "para empresas e pessoas" };

/**
 * Sem IA: o que dá para entender do texto só com palavras: o setor pelas
 * palavras-chave, o tom pelo jeito de escrever. O resto é o próprio texto.
 */
export function entenderSemIA(texto: string, nomeAtual: string): PerfilDoNegocio {
  const limpo = texto.replace(/\s+/g, " ").trim();
  const setor = interpretarEscolha(limpo, OPCOES_DE_SETOR);
  const tom = interpretarEscolha(limpo, Object.entries(PALAVRAS_DO_TOM).map(([valor, palavras]): Opcao => ({ valor, rotulo: valor, palavras })));
  const n = normalizar(limpo);
  const modelo = /\b(empresas?|cnpj|b2b|corporativ)/.test(n) && /\b(pessoas?|cpf|consumidor|b2c|familias?|clientes? finais?)/.test(n)
    ? "mixed" : /\b(empresas?|cnpj|b2b|corporativ)/.test(n) ? "b2b" : /\b(pessoas?|cpf|consumidor|b2c|familias?)/.test(n) ? "b2c" : "";
  return {
    name: nomeAtual,
    business_sector: setor && setor.valor !== "outro" ? setor.valor : "",
    business_model: modelo,
    business_description: limpo.slice(0, 300),
    target_audience: "",
    main_problem_solved: "",
    brand_tone: tom?.valor ?? "",
  };
}

/**
 * "Entendi: Clínica Sorriso, saúde, vende para pessoas.": o que foi entendido,
 * numa frase. Não vai mais para a conversa (a tela fica só com o essencial);
 * fica para logs e para a tela de Configurações contar o que ficou gravado.
 */
export function resumoDoEntendido(p: PerfilDoNegocio): string {
  const partes: string[] = [];
  if (p.name) partes.push(p.name);
  if (p.business_sector) partes.push(p.business_sector.startsWith("outro:") ? p.business_sector.slice(6) : (ROTULO_DO_SETOR[p.business_sector] ?? p.business_sector));
  if (p.business_model && MODELO_EM_PALAVRAS[p.business_model]) partes.push(`vende ${MODELO_EM_PALAVRAS[p.business_model]}`);
  return partes.length ? `Entendi: ${partes.join(", ")}.` : "Entendi.";
}

/** O mesmo texto, sem contar espaço e quebra de linha: enviar o resumo sem mexer é manter. */
function mesmoTexto(a: string, b: string): boolean {
  const limpo = (t: string) => t.replace(/\s+/g, " ").trim();
  return limpo(a) === limpo(b);
}

/**
 * A primeira pergunta: o negócio, numa resposta só. A IA tira dali o nome, o
 * setor, para quem vende, o que vende, o problema que resolve e o tom; a
 * conversa grava tudo e conta o que entendeu. Sem IA, o texto vira a
 * descrição e o resto fica para a atendente inferir; a conversa não para.
 */
export const negocio: RoteiroDeAcao = async (d) => {
  const s = d.servicos.negocio;
  const nomeAtual = nomeDaEmpresa(d.ctx);
  // Na revisão (o "Voltar" da barra), o campo já vem com o resumo guardado: enviar igual mantém.
  const revisao = !!d.ctx.revisao;
  const guardado = revisao ? String(d.ctx.org?.business_description ?? "").trim() : "";

  const r = guardado
    ? await d.perguntar(
        ["Este é o resumo que eu guardei do seu negócio.", "Se algo mudou, edite e envie. Se está certo, é só enviar."],
        { multilinha: true, max: 1500, valorInicial: guardado, testid: "setup-negocio" },
      )
    : await d.perguntar(
        nomeAtual
          ? `Me conta da ${nomeAtual}: o que vocês vendem, para quem, e o que o cliente ganha com isso. Pode escrever à vontade.`
          : "Me conta do seu negócio: o nome da empresa, o que vocês vendem, para quem, e o que o cliente ganha com isso. Pode escrever à vontade.",
        { multilinha: true, max: 1500, exemplo: EXEMPLO, testid: "setup-negocio" },
      );
  if (r.cancelada) return {};
  // Sem mudança, nada é entendido de novo nem gravado (a IA não roda à toa).
  if (guardado && mesmoTexto(r.texto, guardado)) return { resumo: "Combinado, fica como está." };

  let perfil: PerfilDoNegocio;
  let semIA = false;
  const andamento = await d.mostrar({ tipo: "andamento", texto: "Deixa eu entender…" });
  try {
    perfil = await s.extrair(r.texto);
    d.atualizar(andamento, null);
  } catch (e) {
    d.atualizar(andamento, null);
    if (d.encerrado()) return {};
    console.warn("[conversa] extract-business-profile indisponível; seguindo sem IA", mensagemDe(e));
    perfil = entenderSemIA(r.texto, nomeAtual);
    semIA = true;
  }

  // Sem nome no cadastro nem no texto: é a única coisa que precisa ser perguntada à parte.
  let nome = perfil.name.trim() || nomeAtual;
  if (!nome) {
    const n = await d.perguntar("E o nome da empresa, como vocês chamam?", { max: 120, exemplo: "Nome da empresa", testid: "setup-org-name" });
    if (n.cancelada) return {};
    nome = n.texto.trim();
  }

  const patch: Record<string, unknown> = { name: nome };
  if (perfil.business_sector) patch.business_sector = perfil.business_sector;
  if (perfil.business_model) patch.business_model = perfil.business_model;
  patch.business_description = perfil.business_description || r.texto.trim().slice(0, 300);
  if (perfil.target_audience) patch.target_audience = perfil.target_audience;
  if (perfil.main_problem_solved) patch.main_problem_solved = perfil.main_problem_solved;
  if (perfil.brand_tone) patch.brand_tone = perfil.brand_tone;
  try {
    await s.gravar(patch);
  } catch (e) {
    if (d.encerrado()) return {};
    await d.falar(`Não consegui gravar (${mensagemDe(e)}). Vamos seguir; dá para completar em Configurações › Empresa.`);
    return { pulou: true, etapasTambem: ["voce", "publico"] };
  }

  // Sem repetir o que foi entendido (nome, setor, modelo): a pessoa acabou de
  // escrever isso; o que ficou gravado está em Configurações › Empresa. Na tela,
  // só o sinal de que seguimos.
  await d.falar(
    semIA
      ? "Perfeito. Guardei o que você escreveu; o que faltar eu pergunto na hora certa."
      : revisao ? "Pronto, atualizei." : "Perfeito.",
  );
  return { etapasTambem: ["voce", "publico"] };
};

