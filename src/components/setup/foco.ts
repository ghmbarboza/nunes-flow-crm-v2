/**
 * O foco está "em lugar nenhum": no body, ou num contêiner acima da tela (o
 * `FluxoSetup` foca o contêiner da fase quando ainda não há título). Aí a tela
 * pode levar o foco ao título dela; se a pessoa já está noutro controle, não.
 */
export function focoSemDono(secao: HTMLElement | null): boolean {
  const ativo = document.activeElement;
  if (!ativo || ativo === document.body || ativo === document.documentElement) return true;
  return !!secao && ativo !== secao && ativo.contains(secao);
}
