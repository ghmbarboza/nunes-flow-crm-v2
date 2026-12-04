/**
 * As linhas do cartão "Sistemas da sua empresa" (Configurações › Integrações),
 * sem tela: quem entra, em que ordem, o estado em palavras simples e a ação de
 * cada linha. Spec: docs/spec-ux-sistemas.md.
 */
import type { TomEstado } from "@/components/via";
import {
  numeroVisivel, ORDEM_DOS_PASSOS, passoVisivel, servicoDoCofre, type PassoDaJornada,
} from "@/components/conexao/jornada";
import { PASSOS_DA_BARRA } from "@/components/conexao/textos";
import { linkDaConexao, type LinhaFerramenta, type StatusFerramenta } from "@/lib/ferramentaExterna";
import { sistemaPorId } from "@/lib/sistemas";

/** Em que pé está a conexão. A resposta do onboarding (`a_conectar`) e o "Agora não" (`dispensada`) ainda não são conexão. */
export type SituacaoDaConexao = "falta_terminar" | "conectado" | "desconectado";

const SITUACAO: Partial<Record<StatusFerramenta, SituacaoDaConexao>> = {
  conectando: "falta_terminar",
  conectada: "conectado",
  desconectada: "desconectado",
};

/** A situação da linha no cartão; null: a linha não entra na lista. */
export function situacaoDaConexao(l: LinhaFerramenta): SituacaoDaConexao | null {
  return SITUACAO[l.status] ?? null;
}

/** O que pede ação vem antes: falta terminar, depois conectado, depois desconectado. */
const ORDEM: readonly SituacaoDaConexao[] = ["falta_terminar", "conectado", "desconectado"];

/** As linhas do cartão, na ordem dele. Dentro de cada grupo, a ordem do banco (a mais nova primeiro). */
export function conexoesDoCartao(linhas: LinhaFerramenta[]): LinhaFerramenta[] {
  return ORDEM.flatMap((situacao) => linhas.filter((l) => situacaoDaConexao(l) === situacao));
}

/** O nome de reserva, para o sistema sem nome no catálogo nem escrito. */
const SEM_NOME = "Seu sistema";

/** O nome do catálogo ou o que o dono escreveu; null quando não há nenhum dos dois. */
function nomeConhecido(l: LinhaFerramenta): string | null {
  return sistemaPorId(l.sistema)?.nome ?? (l.nome?.trim() || null);
}

/** O nome que o dono reconhece: o do catálogo, o que ele escreveu ou "Seu sistema". */
export function nomeDoSistema(l: LinhaFerramenta): string {
  return nomeConhecido(l) ?? SEM_NOME;
}

/**
 * O nome de cada sistema pela chave da conexão dele no cofre (`conexao_<8 hex>`), para a
 * lista "Chaves cadastradas" dizer de qual sistema é cada chave. O sistema sem nome fica de
 * fora (a lista mostra o fim do id); dois com o mesmo nome levam o fim do id junto.
 */
export function nomesDasConexoes(linhas: readonly LinhaFerramenta[]): Record<string, string> {
  const comNome = linhas.flatMap((l) => {
    const nome = nomeConhecido(l);
    return nome ? [{ servico: servicoDoCofre(l.id), nome }] : [];
  });
  const vezes = new Map<string, number>();
  const igual = (nome: string) => nome.toLocaleLowerCase("pt-BR");
  for (const { nome } of comNome) vezes.set(igual(nome), (vezes.get(igual(nome)) ?? 0) + 1);
  return Object.fromEntries(
    comNome.map(({ servico, nome }) => [
      servico,
      (vezes.get(igual(nome)) ?? 0) > 1 ? `${nome} (${servico.replace(/^conexao_/, "")})` : nome,
    ]),
  );
}

/** O nome no meio de uma frase: o de reserva vai em minúscula ("a conexão do seu sistema"). */
export function nomeNaFrase(l: LinhaFerramenta): string {
  const nome = nomeDoSistema(l);
  return nome === SEM_NOME ? "seu sistema" : nome;
}

/** A letra do quadrado da linha: a primeira letra ou número do nome, maiúscula. Sem nenhum, "S" (de "Seu sistema"). */
export function inicialDoSistema(nome: string): string {
  const letra = nome.match(/[\p{L}\p{N}]/u)?.[0];
  return letra ? letra.toLocaleUpperCase("pt-BR") : "S";
}

/** A conexão foi feita pela conversa (chave no cofre `conexao_<8 hex>`): dá para desconectar daqui. A do Studio, não. */
export function daJornada(l: LinhaFerramenta): boolean {
  return l.status === "conectada" && l.origem !== "studio" && l.origem !== "manual" && !!l.segredo && l.segredo === servicoDoCofre(l.id);
}

/** O passo gravado na `jornada`, se for um que a conversa conhece. */
export function lerPasso(bruto: unknown): PassoDaJornada | null {
  return typeof bruto === "string" && (ORDEM_DOS_PASSOS as readonly string[]).includes(bruto) ? (bruto as PassoDaJornada) : null;
}

/** O espaço que não quebra a linha. */
const NBSP = "\u00a0";

/**
 * O estado da linha, para o `Estado` do kit ("Falta terminar. Parou no passo 2
 * de 3: Acesso", com os nomes da barra da conversa); sem o passo, só "Falta
 * terminar". Conectado não promete mais nada: a conexão pelo Studio nem sempre
 * dá leitura à IA. Vale só para as linhas de `conexoesDoCartao`.
 */
export function estadoDaConexao(l: LinhaFerramenta, passo: PassoDaJornada | null): { tom: TomEstado; rotulo: string } {
  const situacao = situacaoDaConexao(l);
  if (situacao === "conectado") return { tom: "sucesso", rotulo: "Conectado" };
  if (situacao === "falta_terminar") {
    const rotulo = passo ? PASSOS_DA_BARRA.find((p) => p.chave === passoVisivel(passo))?.rotulo : undefined;
    if (!passo || !rotulo) return { tom: "atencao", rotulo: "Falta terminar" };
    // Espaço que não quebra: "passo 2 de 3" nunca se parte entre duas linhas.
    const ondeParou = ["passo", numeroVisivel(passo), "de", PASSOS_DA_BARRA.length].join(NBSP);
    return { tom: "atencao", rotulo: `Falta terminar. Parou no ${ondeParou}: ${rotulo}` };
  }
  return { tom: "neutro", rotulo: "Desconectado" };
}

export interface AcaoDaConexao {
  /** O que o botão mostra. */
  rotulo: "Continuar" | "Gerenciar" | "Conectar de novo";
  /** O nome para o leitor de tela: começa pelo rótulo e diz de qual sistema é. */
  rotuloAcessivel: string;
  /** A conversa da conexão desta linha. */
  para: string;
  testId: string;
}

/**
 * O botão único da linha. Os três abrem a conversa da conexão dela, que sabe
 * retomar, conferir e religar. Vale só para as linhas de `conexoesDoCartao`.
 */
export function acaoDaConexao(l: LinhaFerramenta): AcaoDaConexao {
  const nome = nomeNaFrase(l);
  const para = linkDaConexao(l.id);
  const situacao = situacaoDaConexao(l);
  if (situacao === "falta_terminar") {
    return { rotulo: "Continuar", rotuloAcessivel: `Continuar a conexão do ${nome}`, para, testId: "integration-sistema-continuar" };
  }
  if (situacao === "conectado") {
    return { rotulo: "Gerenciar", rotuloAcessivel: `Gerenciar a conexão do ${nome}`, para, testId: "integration-sistema-gerenciar" };
  }
  return { rotulo: "Conectar de novo", rotuloAcessivel: `Conectar de novo o ${nome}`, para, testId: "integration-sistema-religar" };
}
