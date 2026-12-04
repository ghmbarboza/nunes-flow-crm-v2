import type { Autor } from "./Balao";

/** Mensagens agrupadas: as falas desde a última resposta, e a resposta que as fecha. */
export function porGrupo<M extends { grupo: string }>(mensagens: M[]): M[][] {
  const grupos: M[][] = [];
  for (const m of mensagens) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo[0].grupo === m.grupo) ultimo.push(m);
    else grupos.push([m]);
  }
  return grupos;
}

/** Como no WhatsApp: mensagens seguidas do mesmo autor formam um turno, e só o primeiro balão dele tem a pontinha. */
export function iniciosDeTurno(mensagens: { id: string; de: Autor }[]): Set<string> {
  const inicio = new Set<string>();
  mensagens.forEach((m, i) => { if (i === 0 || mensagens[i - 1].de !== m.de) inicio.add(m.id); });
  return inicio;
}
