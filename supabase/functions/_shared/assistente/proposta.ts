// A ferramenta otimizar_prompt_ia do assistente: cria a proposta e roda o
// otimizador em segundo plano (docs/spec-assistente-propostas.md). Desde o
// diagnóstico (docs/spec-assistente-diagnostico.md), o padrão é o ajuste
// pontual (gerarAjuste, poucas linhas); o prompt inteiro só é revisto quando a
// pessoa pede a revisão geral. Pura: o banco, a IA e o EdgeRuntime chegam como
// dependências, para o vitest testar.

import {
  lerPedido, lerSaidaDoOtimizador, linhasParaConferir, montarPedidoDoOtimizador, textosDoDado,
  type DadosDoOtimizador, type MudancaProposta,
} from "./otimizador.ts";
import { lerSaidaDoAjuste, MAX_LINHAS_DO_AJUSTE, MAX_TROCAS, montarPedidoDoAjuste, type DadosDoAjuste, type MotivoDoAjuste } from "./ajuste.ts";
import type { RespostaDaIA } from "./conversasDaIa.ts";
import { PERGUNTA_DO_DIAGNOSTICO } from "./instrucoes.ts";

/** Por que o banco não criou a proposta (criar_proposta_assistente). */
export type MotivoCriar = "sem_permissao" | "sem_config" | "sem_prompt" | "prompt_grande" | "limite" | "em_andamento";

export type RespostaCriar =
  | { ok: true; id: string; versao_base: number; prompt_base: string }
  | { ok: false; motivo: MotivoCriar; id?: string; limite?: number };

/** O que o otimizador grava na proposta: pronta (pendente) ou falhou. */
export type CamposDoResultado =
  | {
      status: "pendente";
      conteudo: string;
      resumo: string;
      mudancas: MudancaProposta[];
      /** alertas: as linhas novas que a pessoa deve conferir (linhasParaConferir). */
      sugestoes: { mover_para_conhecimento: string[]; para_perfil_origem: string[]; alertas: string[] };
      perguntas: string[];
      o_que_testar: string[];
      modelo: string;
      pronta_em: string;
    }
  | { status: "falhou"; erro: string; modelo: string | null };

export interface DepsOtimizacao {
  /** criar_proposta_assistente, com o JWT de quem pediu. */
  criarProposta(pedido: string): Promise<RespostaCriar>;
  /** Os dados da empresa, lidos com o JWT de quem pediu (o RLS vale). */
  coletarDados(): Promise<Omit<DadosDoOtimizador, "pedido" | "promptAtual">>;
  /**
   * A IA na tarefa "otimizacao", com o prazo final da fila (hora absoluta, em
   * ms). Lança ErroIA (com `publico`) quando falha.
   */
  chamarOtimizador(pedido: { system: string; usuario: string; prazoFinalMs: number }): Promise<{ texto: string; modelo: string }>;
  /**
   * A IA do ajuste pontual: a mesma tarefa "otimizacao", com o teto de saída
   * MAX_TOKENS_DO_AJUSTE e o prazo final da fila. Lança ErroIA quando falha.
   */
  chamarAjuste(pedido: { system: string; usuario: string; prazoFinalMs: number }): Promise<{ texto: string; modelo: string }>;
  /** lerCaso (leituraDasConversas.ts) com o JWT de quem pediu: o RLS vale. */
  lerCaso(mensagemId: string): Promise<RespostaDaIA | null>;
  /** Grava o resultado só se a proposta ainda estiver "gerando" (service role). */
  gravar(id: string, campos: CamposDoResultado): Promise<void>;
  /** EdgeRuntime.waitUntil: a tarefa segue depois da resposta ao painel. */
  emSegundoPlano(tarefa: Promise<unknown>): void;
  /**
   * Até quando o otimizador pode rodar (hora absoluta, em ms): o começo do
   * pedido HTTP mais PRAZO_TOTAL_DO_PEDIDO_MS. Sem ele, conta da geração.
   */
  prazoFinalMs?: number;
}

/**
 * Prazo do pedido inteiro, contado da chegada dele à function (o chat, a
 * coleta e o otimizador no segundo plano). Fica abaixo dos 150 s que a function
 * tem no plano grátis do Supabase (o EdgeRuntime.waitUntil não passa disso): a
 * fila de provedores corta a IA nesse prazo e o otimizador grava "falhou"
 * antes de a function cair, e o painel não espera à toa.
 */
export const PRAZO_TOTAL_DO_PEDIDO_MS = 140_000;
/** Folga depois do prazo final: a fila já cortou a IA; isto só garante o "falhou". */
export const FOLGA_DO_PRAZO_MS = 2_000;
/** Tetos das colunas de assistente_propostas que o gravar respeita. */
export const MAX_ERRO = 500;
export const MAX_MODELO = 120;

/** A conversa de onde sai o pedido: a mensagem atual e o histórico bruto. */
export interface ConversaDoPedido {
  pergunta: string;
  historico: { papel: string; texto: string }[];
}

/**
 * O argumento do otimizar_prompt_ia que vale: o `pedido` do modelo nunca vale,
 * e se o prompt é revisto inteiro quem decide é lerPedido (o escopo do pedido
 * da pessoa), nunca o modelo.
 */
export interface OpcoesDaOtimizacao {
  /** A resposta da IA que a pessoa confirmou como errada (de respostas_da_ia, no link: mensagem=). */
  mensagemId?: string | null;
}

/** Sobrando menos que isto até o prazo final, o ajuste recusado não tenta de novo. */
export const MIN_PARA_TENTAR_DE_NOVO_MS = 40_000;

export interface ResultadoOtimizar {
  /** O que volta ao modelo do chat como resultado da ferramenta. */
  paraOModelo: Record<string, unknown>;
  /** A proposta que o painel acompanha (gerando ou em andamento), ou null. */
  propostaId: string | null;
  /** Que caminho a proposta tomou, quando nasceu: decide a frase de reserva do index.ts. */
  caminho?: "inteiro" | "ajuste";
}

/**
 * A ferramenta otimizar_prompt_ia. O pedido sai da conversa da pessoa
 * (pedidoDaPessoa); o argumento que o modelo escreveu nunca chega aqui.
 *
 * Contrato:
 * - a mensagem atual não pede mudança na IA (pedidoSobreAIA): não chama o
 *   banco; devolve um erro dizendo ao modelo para não criar proposta e
 *   responder o que a pessoa perguntou;
 * - o banco recusou: devolve o texto de textoDoMotivo; em_andamento devolve
 *   também `propostaId` (o painel acompanha a que já está sendo gerada);
 * - a RPC lançou (rede, banco fora): devolve um erro com frase para o modelo
 *   e `propostaId` null, sem derrubar o chat;
 * - criou: coleta os dados; se a coleta falhar, grava falhou e devolve erro
 *   (com `propostaId`, para o card mostrar a falha); senão agenda
 *   gerarProposta em segundo plano (com o prompt_base que o banco devolveu) e
 *   devolve {situacao: "gerando", proposta_id, instrucao} com `propostaId`. A
 *   instrucao pede ao modelo uma frase dizendo que a proposta está sendo
 *   preparada, aparece num card em cerca de 1 minuto e que nada muda até a
 *   pessoa clicar em Aplicar.
 *
 * Desde o diagnóstico (docs/spec-assistente-diagnostico.md), no lugar da
 * primeira regra acima:
 * - o pedido é lerPedido(pergunta, historico); null devolve o erro de hoje
 *   (TEXTO_SEM_PEDIDO), sem chamar o banco;
 * - tipo "reclamacao" também não chama o banco: devolve ao modelo o erro
 *   "Antes de propor, descubra o erro: pergunte o caso, mostre a resposta da
 *   IA com o link e pergunte \"Foi isto? Qual seria o certo?\"." e
 *   `propostaId` null;
 * - escopo "inteiro" segue o caminho acima (gerarProposta, o prompt inteiro);
 *   escopo "trecho" é o ajuste pontual (gerarAjuste), com DadosDoAjuste: o
 *   pedido, o prompt_base, o caso, e o perfil, a configuração sem o prompt e
 *   os fatos da mesma coleta (coletarDados);
 * - `opcoes.mensagemId` presente: lido com deps.lerCaso ANTES de criar a
 *   proposta; id que não é uuid, caso null ou leitura que lança devolvem ao
 *   modelo o erro "Não achei essa resposta da IA. Chame respostas_da_ia com o
 *   conversa_id do link e mostre a resposta à pessoa antes de propor." e
 *   `propostaId` null, sem gastar proposta; sem mensagemId, o caso é null; no
 *   escopo "inteiro" o mensagemId é ignorado;
 * - `caminho` volta preenchido sempre que a proposta nasce ("inteiro" ou
 *   "ajuste"); no ajuste, a instrucao de "gerando" diz que o card aparece em
 *   instantes (não em 1 minuto) e que nada muda até a pessoa clicar em
 *   Aplicar.
 */
export async function iniciarOtimizacao(deps: DepsOtimizacao, conversa: ConversaDoPedido, opcoes: OpcoesDaOtimizacao = {}): Promise<ResultadoOtimizar> {
  const historico = Array.isArray(conversa.historico) ? conversa.historico : [];
  // Só a mensagem da pessoa autoriza: o que veio de ferramenta não vira pedido.
  const lido = lerPedido(conversa.pergunta, historico);
  if (!lido) return { paraOModelo: { erro: TEXTO_SEM_PEDIDO }, propostaId: null };
  // A reclamação sozinha não diz o erro: primeiro o diagnóstico, sem gastar proposta.
  if (lido.tipo === "reclamacao") return { paraOModelo: { erro: TEXTO_ANTES_DO_DIAGNOSTICO }, propostaId: null };
  const pedido = lido.pedido;
  // O escopo sai do pedido da pessoa (lerPedido), nunca do argumento do modelo.
  const caminho: "inteiro" | "ajuste" = lido.escopo === "inteiro" ? "inteiro" : "ajuste";

  // O caso confirmado é lido antes de criar a proposta: id errado não gasta proposta.
  let caso: RespostaDaIA | null = null;
  const mensagemId = typeof opcoes?.mensagemId === "string" ? opcoes.mensagemId.trim() : "";
  if (caminho === "ajuste" && mensagemId) {
    if (!UUID.test(mensagemId)) return { paraOModelo: { erro: TEXTO_CASO_NAO_ACHADO }, propostaId: null };
    try {
      caso = await deps.lerCaso(mensagemId);
    } catch (e) {
      console.error("[assistente] ler o caso:", mensagemDoErro(e));
      caso = null;
    }
    if (!caso) return { paraOModelo: { erro: TEXTO_CASO_NAO_ACHADO }, propostaId: null };
  }

  let criada: RespostaCriar;
  try {
    criada = respostaValida(await deps.criarProposta(pedido));
  } catch (e) {
    console.error("[assistente] criar proposta:", mensagemDoErro(e));
    return { paraOModelo: { erro: TEXTO_FALHA_AO_CRIAR }, propostaId: null };
  }

  // Comparação explícita: o tsc do app (sem strictNullChecks) só separa a união assim.
  if (criada.ok === false) {
    if (criada.motivo === "em_andamento" && criada.id) {
      // O painel acompanha a que já está sendo gerada, sem gastar outra.
      return {
        paraOModelo: { situacao: "em_andamento", proposta_id: criada.id, instrucao: textoDoMotivo("em_andamento") },
        propostaId: criada.id,
      };
    }
    return { paraOModelo: { erro: textoDoMotivo(criada.motivo, criada.limite), motivo: criada.motivo }, propostaId: null };
  }

  let dados: Omit<DadosDoOtimizador, "pedido" | "promptAtual">;
  try {
    dados = await deps.coletarDados();
  } catch (e) {
    console.error("[assistente] coletar dados da proposta:", mensagemDoErro(e));
    await gravarFalha(deps, criada.id, ERRO_NA_COLETA, null);
    return { paraOModelo: { erro: TEXTO_FALHA_NA_COLETA, proposta_id: criada.id }, propostaId: criada.id, caminho };
  }

  // O prompt de base é o que o banco gravou na proposta: o "antes" do diff e
  // o que aplicar confere depois.
  const tarefa = caminho === "inteiro"
    ? gerarProposta(deps, criada.id, { ...dados, pedido, promptAtual: criada.prompt_base })
    // O ajuste só precisa do perfil, da configuração e dos fatos; o caso diz o erro.
    : gerarAjuste(deps, criada.id, {
        pedido, promptAtual: criada.prompt_base, caso, perfilEmpresa: dados.perfilEmpresa, configIa: dados.configIa, fatos: dados.fatos,
      });
  try {
    deps.emSegundoPlano(tarefa);
  } catch (e) {
    console.error("[assistente] segundo plano:", mensagemDoErro(e));
  }
  return {
    paraOModelo: { situacao: "gerando", proposta_id: criada.id, instrucao: caminho === "inteiro" ? INSTRUCAO_GERANDO : INSTRUCAO_GERANDO_AJUSTE },
    propostaId: criada.id,
    caminho,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEXTO_ANTES_DO_DIAGNOSTICO =
  `Antes de propor, descubra o erro: pergunte o caso, mostre a resposta da IA com o link e pergunte "${PERGUNTA_DO_DIAGNOSTICO}".`;
const TEXTO_CASO_NAO_ACHADO =
  "Não achei essa resposta da IA. Chame respostas_da_ia com o conversa_id do link e mostre a resposta à pessoa antes de propor.";
const INSTRUCAO_GERANDO_AJUSTE =
  "O ajuste está sendo preparado. Responda em uma frase: ele aparece num card aqui em instantes, e nada muda até a pessoa clicar em Aplicar.";

const TEXTO_SEM_PEDIDO =
  "A mensagem atual da pessoa não pede mudança na IA de atendimento. Não crie proposta. Responda o que ela perguntou.";
const TEXTO_FALHA_AO_CRIAR =
  "Não consegui criar a proposta agora. Diga que houve uma falha e peça para tentar de novo em instantes.";
const TEXTO_FALHA_NA_COLETA =
  "Não consegui ler os dados da empresa para preparar a proposta. Diga que houve uma falha e peça para tentar de novo em instantes.";
const ERRO_NA_COLETA = "Não consegui ler os dados da empresa. Peça de novo.";
const INSTRUCAO_GERANDO =
  "A proposta está sendo preparada. Responda em uma frase: ela aparece num card aqui em cerca de 1 minuto, e nada muda até a pessoa clicar em Aplicar.";
const ERRO_PRAZO = "A IA demorou mais que o normal. Peça de novo.";
const ERRO_INCOMPLETA = "A proposta veio incompleta. Peça de novo.";
const ERRO_SEM_EXPLICACAO = "A proposta veio sem a explicação do que muda. Peça de novo.";
const ERRO_GENERICO = "Não consegui preparar a proposta agora. Peça de novo em instantes.";
const ERRO_AO_SALVAR = "Não consegui salvar a proposta. Peça de novo.";

const MOTIVOS: readonly MotivoCriar[] = ["sem_permissao", "sem_config", "sem_prompt", "prompt_grande", "limite", "em_andamento"];

/** O que o banco devolveu, conferido: formato estranho conta como falha da RPC. */
function respostaValida(bruto: unknown): RespostaCriar {
  const r = (bruto ?? {}) as Record<string, unknown>;
  if (r.ok === true && typeof r.id === "string" && r.id && typeof r.prompt_base === "string") {
    return { ok: true, id: r.id, versao_base: Number(r.versao_base) || 0, prompt_base: r.prompt_base };
  }
  if (r.ok === false && MOTIVOS.includes(r.motivo as MotivoCriar)) {
    return {
      ok: false,
      motivo: r.motivo as MotivoCriar,
      ...(typeof r.id === "string" && r.id ? { id: r.id } : {}),
      ...(Number(r.limite) > 0 ? { limite: Number(r.limite) } : {}),
    };
  }
  throw new Error("resposta inesperada de criar_proposta_assistente");
}

function mensagemDoErro(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A frase do ErroIA (já escrita para a pessoa), quando o erro tem uma. */
function fraseDoErro(e: unknown): string | null {
  const publico = e && typeof e === "object" ? (e as { publico?: unknown }).publico : undefined;
  return typeof publico === "string" && publico.trim() ? publico.trim() : null;
}

/** Grava "falhou" sem lançar: se nem isso der, fica só o log. */
async function gravarFalha(deps: DepsOtimizacao, id: string, erro: string, modelo: string | null): Promise<void> {
  try {
    await deps.gravar(id, { status: "falhou", erro: erro.slice(0, MAX_ERRO), modelo: modelo ? modelo.slice(0, MAX_MODELO) : null });
  } catch (e) {
    console.error("[assistente] gravar falha da proposta:", id, mensagemDoErro(e));
  }
}

/**
 * Roda o otimizador e grava o resultado. Nunca lança.
 *
 * Contrato:
 * - o prazo final é deps.prazoFinalMs (ou agora mais PRAZO_TOTAL_DO_PEDIDO_MS);
 *   se ele já passou, grava falhou na hora, sem chamar a IA;
 * - chama deps.chamarOtimizador com montarPedidoDoOtimizador(dados) e o prazo
 *   final (a fila corta a IA nele) e espera até o prazo final mais
 *   FOLGA_DO_PRAZO_MS; passou disso, grava falhou ("A IA demorou mais que o
 *   normal. Peça de novo.");
 * - leitura que não passa em lerSaidaDoOtimizador grava falhou com uma frase
 *   para a pessoa: "A proposta veio sem a explicação do que muda. Peça de
 *   novo." quando o prompt mudou sem mudanças explicadas (incompleta), "A
 *   proposta veio incompleta. Peça de novo." nos outros casos;
 * - grava em sugestoes.alertas as linhas de linhasParaConferir (os textos dos
 *   fatos e das pendências saem de `dados`);
 * - erro da IA com `publico` (ErroIA) grava falhou com essa mensagem; outro
 *   erro, com uma genérica;
 * - corta os textos nos tetos da tabela (erro MAX_ERRO, modelo MAX_MODELO;
 *   o resumo já vem cortado da leitura); se gravar "pendente" falhar, tenta
 *   gravar "falhou"; se isso também falhar, só registra no log.
 */
export async function gerarProposta(deps: DepsOtimizacao, id: string, dados: DadosDoOtimizador): Promise<void> {
  let modelo: string | null = null;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    const prazoFinalMs = Number.isFinite(deps.prazoFinalMs) ? Number(deps.prazoFinalMs) : Date.now() + PRAZO_TOTAL_DO_PEDIDO_MS;
    const falta = prazoFinalMs - Date.now();
    if (falta <= 0) {
      // O chat e a coleta já gastaram o prazo: chamar a IA seria pagar por nada.
      console.error("[assistente] otimizador sem prazo para rodar:", id);
      await gravarFalha(deps, id, ERRO_PRAZO, null);
      return;
    }
    const pedido = { ...montarPedidoDoOtimizador(dados), prazoFinalMs };
    const prazo = new Promise<typeof PRAZO_VENCIDO>((resolver) => {
      relogio = setTimeout(() => resolver(PRAZO_VENCIDO), falta + FOLGA_DO_PRAZO_MS);
    });
    const resposta = await Promise.race([deps.chamarOtimizador(pedido), prazo]);
    if (resposta === PRAZO_VENCIDO) {
      console.error("[assistente] otimizador passou do prazo:", id);
      await gravarFalha(deps, id, ERRO_PRAZO, null);
      return;
    }
    modelo = typeof resposta.modelo === "string" ? resposta.modelo.slice(0, MAX_MODELO) : null;

    const leitura = lerSaidaDoOtimizador(resposta.texto, dados.promptAtual);
    if (leitura.ok === false) {
      console.error("[assistente] saída do otimizador recusada:", id, leitura.motivo, leitura.detalhe ?? "");
      await gravarFalha(deps, id, leitura.motivo === "incompleta" ? ERRO_SEM_EXPLICACAO : ERRO_INCOMPLETA, modelo);
      return;
    }
    const s = leitura.saida;
    const alertas = linhasParaConferir(s.novo_prompt, dados.promptAtual, textosDoDado(dados.fatos), textosDoDado(dados.pendencias));
    try {
      await deps.gravar(id, {
        status: "pendente",
        conteudo: s.novo_prompt,
        resumo: s.resumo,
        mudancas: s.mudancas,
        sugestoes: { mover_para_conhecimento: s.mover_para_conhecimento, para_perfil_origem: s.para_perfil_origem, alertas },
        perguntas: s.perguntas,
        o_que_testar: s.o_que_testar,
        modelo: modelo ?? "",
        pronta_em: new Date().toISOString(),
      });
    } catch (e) {
      console.error("[assistente] gravar proposta pronta:", id, mensagemDoErro(e));
      await gravarFalha(deps, id, ERRO_AO_SALVAR, modelo);
    }
  } catch (e) {
    console.error("[assistente] otimizador:", id, mensagemDoErro(e));
    await gravarFalha(deps, id, fraseDoErro(e) ?? ERRO_GENERICO, modelo);
  } finally {
    clearTimeout(relogio);
  }
}

const PRAZO_VENCIDO = Symbol("prazo vencido");

/**
 * O ajuste pontual: roda a IA do ajuste e grava o resultado. Nunca lança.
 *
 * Contrato: o mesmo de gerarProposta (prazo final, folga, falhas gravadas com
 * frase, tetos das colunas, gravar falhou se o pendente falhar), com:
 * - deps.chamarAjuste com montarPedidoDoAjuste(dados) e a leitura por
 *   lerSaidaDoAjuste;
 * - recusa por trecho_nao_achado, trecho_repetido, sobreposto ou mudou_demais:
 *   uma segunda chamada com a correção (o que deu errado, em uma frase, com o
 *   detalhe), só se faltarem MIN_PARA_TENTAR_DE_NOVO_MS ou mais até o prazo
 *   final; sem_troca e as outras não tentam de novo;
 * - as frases gravadas em erro: mudou_demais "A correção mexia em mais de 10
 *   linhas do prompt. Peça de novo, ou peça a revisão do prompt inteiro.";
 *   trecho_* e sobreposto "Não achei no prompt o trecho a corrigir. Peça de
 *   novo."; sem_troca "Não achei no prompt o que mudar para esse erro. Se
 *   faltou uma informação, ela vira um Fato."; incompleta e as outras, as
 *   mesmas de gerarProposta;
 * - a correção da segunda tentativa não leva "<" nem ">" (saem antes de
 *   entrar no texto): o trecho citado vem do modelo;
 * - alertas: linhasParaConferir(novo, base, [textos dos fatos e o pedido da
 *   pessoa], [cliente, ia e depois do caso]): o valor que a própria pessoa
 *   disse não vira alerta, e a fala do cliente e a resposta errada são tão
 *   não confiáveis quanto a pendência;
 * - sugestoes.para_perfil_origem fica [] (o ajuste não mexe em origem).
 */
export async function gerarAjuste(deps: DepsOtimizacao, id: string, dados: DadosDoAjuste): Promise<void> {
  let modelo: string | null = null;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  try {
    const prazoFinalMs = Number.isFinite(deps.prazoFinalMs) ? Number(deps.prazoFinalMs) : Date.now() + PRAZO_TOTAL_DO_PEDIDO_MS;
    let correcao: string | undefined;
    for (let tentativa = 1; tentativa <= 2; tentativa++) {
      const falta = prazoFinalMs - Date.now();
      if (falta <= 0) {
        // O chat e a coleta já gastaram o prazo: chamar a IA seria pagar por nada.
        console.error("[assistente] ajuste sem prazo para rodar:", id);
        await gravarFalha(deps, id, ERRO_PRAZO, modelo);
        return;
      }
      // A segunda tentativa usa o mesmo prazo final: a function não tem mais tempo.
      const pedido = { ...montarPedidoDoAjuste(dados, correcao), prazoFinalMs };
      const prazo = new Promise<typeof PRAZO_VENCIDO>((resolver) => {
        relogio = setTimeout(() => resolver(PRAZO_VENCIDO), falta + FOLGA_DO_PRAZO_MS);
      });
      const resposta = await Promise.race([deps.chamarAjuste(pedido), prazo]);
      clearTimeout(relogio);
      if (resposta === PRAZO_VENCIDO) {
        console.error("[assistente] ajuste passou do prazo:", id);
        await gravarFalha(deps, id, ERRO_PRAZO, modelo);
        return;
      }
      modelo = typeof resposta.modelo === "string" ? resposta.modelo.slice(0, MAX_MODELO) : null;

      const leitura = lerSaidaDoAjuste(resposta.texto, dados.promptAtual);
      if (leitura.ok === false) {
        console.error("[assistente] saída do ajuste recusada:", id, tentativa, leitura.motivo, leitura.detalhe ?? "");
        const sobra = prazoFinalMs - Date.now();
        // Só o erro que o modelo consegue corrigir tenta de novo, e só se der tempo.
        if (tentativa === 1 && TENTA_DE_NOVO.includes(leitura.motivo) && sobra >= MIN_PARA_TENTAR_DE_NOVO_MS) {
          correcao = textoDaCorrecao(leitura.motivo, leitura.detalhe);
          continue;
        }
        await gravarFalha(deps, id, fraseDoAjuste(leitura.motivo), modelo);
        return;
      }

      const s = leitura.saida;
      // O valor que a própria pessoa disse não vira alerta; a fala do cliente e
      // a resposta errada são tão pouco confiáveis quanto a pendência.
      const doCaso = dados.caso ? [dados.caso.cliente, dados.caso.ia, dados.caso.depois].filter((t): t is string => !!t) : [];
      const alertas = linhasParaConferir(s.novo_prompt, dados.promptAtual, [...textosDoDado(dados.fatos), String(dados.pedido ?? "")], doCaso);
      try {
        await deps.gravar(id, {
          status: "pendente",
          conteudo: s.novo_prompt,
          resumo: s.resumo,
          mudancas: s.mudancas,
          sugestoes: { mover_para_conhecimento: s.mover_para_conhecimento, para_perfil_origem: [], alertas },
          perguntas: s.perguntas,
          o_que_testar: s.o_que_testar,
          modelo: modelo ?? "",
          pronta_em: new Date().toISOString(),
        });
      } catch (e) {
        console.error("[assistente] gravar ajuste pronto:", id, mensagemDoErro(e));
        await gravarFalha(deps, id, ERRO_AO_SALVAR, modelo);
      }
      return;
    }
  } catch (e) {
    console.error("[assistente] ajuste:", id, mensagemDoErro(e));
    await gravarFalha(deps, id, fraseDoErro(e) ?? ERRO_GENERICO, modelo);
  } finally {
    clearTimeout(relogio);
  }
}

/** Recusas que o modelo consegue corrigir numa segunda chamada. */
const TENTA_DE_NOVO: readonly MotivoDoAjuste[] = ["trecho_nao_achado", "trecho_repetido", "sobreposto", "mudou_demais"];

/** O que dizer ao modelo na segunda tentativa: o que foi recusado, em uma frase, com o detalhe. */
function textoDaCorrecao(motivo: MotivoDoAjuste, detalhe?: string): string {
  const d = String(detalhe ?? "").replace(/[<>]/g, "").trim();
  switch (motivo) {
    case "trecho_nao_achado":
      return `O trecho que começa com "${d}" não existe no prompt atual: copie as linhas exatamente como estão nele.`;
    case "trecho_repetido":
      return `O trecho que começa com "${d}" aparece mais de uma vez no prompt atual: inclua mais linhas para ele ser único.`;
    case "sobreposto":
      return `Duas trocas pegam as mesmas linhas (o trecho que começa com "${d}"): junte as duas numa troca só.`;
    default:
      return `As trocas mudavam demais (${d}): o máximo é ${MAX_LINHAS_DO_AJUSTE} linhas mudadas, em até ${MAX_TROCAS} trocas.`;
  }
}

/** A frase gravada em erro quando o ajuste não deu certo. */
function fraseDoAjuste(motivo: MotivoDoAjuste): string {
  switch (motivo) {
    case "mudou_demais":
      return "A correção mexia em mais de 10 linhas do prompt. Peça de novo, ou peça a revisão do prompt inteiro.";
    case "trecho_nao_achado":
    case "trecho_repetido":
    case "sobreposto":
      return "Não achei no prompt o trecho a corrigir. Peça de novo.";
    case "sem_troca":
      return "Não achei no prompt o que mudar para esse erro. Se faltou uma informação, ela vira um Fato.";
    case "incompleta":
      return ERRO_SEM_EXPLICACAO;
    default:
      return ERRO_INCOMPLETA;
  }
}

/** O que dizer ao modelo do chat quando o banco não criou a proposta. */
export function textoDoMotivo(motivo: MotivoCriar, limite?: number): string {
  switch (motivo) {
    case "sem_permissao":
      return "Só um administrador pode mudar a IA de atendimento. Diga isso à pessoa e sugira pedir a um administrador.";
    case "sem_config":
      return "A IA de atendimento ainda não está configurada nesta conta. Diga que primeiro é preciso configurar em Configurações > IA (/settings/ia).";
    case "sem_prompt":
      return "A IA de atendimento ainda não tem prompt. Diga que primeiro é preciso gerar o prompt em Configurações > IA (/settings/ia).";
    case "prompt_grande":
      return "O prompt atual passa de 20 mil caracteres, grande demais para preparar uma proposta. Sugira encurtar o prompt em /settings/ia e levar preços, prazos e políticas para a base de conhecimento (/settings/ia?aba=knowledge).";
    case "limite":
      return `A empresa chegou ao limite de ${limite && limite > 0 ? limite : 10} propostas por dia. Diga que dá para pedir de novo amanhã.`;
    case "em_andamento":
      return "Já existe uma proposta sendo preparada. Diga que ela aparece num card aqui em instantes e que nada muda até a pessoa clicar em Aplicar.";
    default:
      return TEXTO_FALHA_AO_CRIAR;
  }
}
