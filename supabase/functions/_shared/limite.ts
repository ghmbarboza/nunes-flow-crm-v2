// Tetos de uso (achado S10), sem Deno e sem import remoto: o index.ts de cada
// function reserva as vagas pela RPC `reservar_pedido_de_token` antes de
// chamar a IA, enviar uma mensagem ou gravar um formulário. O vitest testa em
// src/lib/limite.test.ts.
//
// Fechado: se o banco não responder, nada sai (503). Sem isso, quem quisesse
// gastar a IA ou disparar mensagens da empresa bastaria esperar o banco
// engasgar.

import type { ClienteBanco, ErroPg } from "./conexao/portas.ts";

/** Erro sem dado pessoal: só o código do Postgres (a mensagem pode trazer nome ou e-mail). */
function erroDoBanco(oQue: string, e: ErroPg | null | undefined): Error {
  return new Error(`${oQue} (código ${e?.code ? String(e.code) : "sem código"})`);
}

export interface Teto {
  chave: string;
  max: number;
  janelaSegundos: number;
  mensagem: string;
}

/** A coluna `pedidos_de_token.chave` aceita de 1 a 200 caracteres. */
export const MAX_CHAVE = 200;

export const MSG_IA_PESSOA = "Você passou do limite de 60 pedidos de IA por hora. Tente de novo em alguns minutos.";
export const MSG_IA_EMPRESA = "Você passou do limite de 300 pedidos de IA da empresa por hora. Tente de novo em alguns minutos.";
export const MSG_IA_PESADA = "Você passou do limite de 10 gerações longas da empresa por hora. Tente de novo em alguns minutos.";
export const MSG_ENVIO_MINUTO = "Você passou do limite de 30 envios por minuto. Tente de novo em alguns minutos.";
export const MSG_ENVIO_HORA = "Você passou do limite de 300 envios por hora. Tente de novo em alguns minutos.";
export const MSG_FORMULARIO = "Recebemos muitos envios agora. Tente de novo em um minuto.";
export const MSG_LIMITE_INDISPONIVEL = "Não deu para conferir o limite de uso agora. Tente de novo em instantes.";

export const TETOS = {
  iaPessoa: (org: string, user: string): Teto =>
    ({ chave: `ia:${org}:${user}`, max: 60, janelaSegundos: 3600, mensagem: MSG_IA_PESSOA }),
  iaEmpresa: (org: string): Teto =>
    ({ chave: `ia:${org}`, max: 300, janelaSegundos: 3600, mensagem: MSG_IA_EMPRESA }),
  iaPesada: (org: string): Teto =>
    ({ chave: `ia-pesada:${org}`, max: 10, janelaSegundos: 3600, mensagem: MSG_IA_PESADA }),
  envioMinuto: (org: string, user: string): Teto =>
    ({ chave: `envio-min:${org}:${user}`, max: 30, janelaSegundos: 60, mensagem: MSG_ENVIO_MINUTO }),
  envioHora: (org: string, user: string): Teto =>
    ({ chave: `envio-hora:${org}:${user}`, max: 300, janelaSegundos: 3600, mensagem: MSG_ENVIO_HORA }),
  formIp: (form: string, ip: string): Teto =>
    ({ chave: `form-ip:${form}:${ip}`, max: 10, janelaSegundos: 60, mensagem: MSG_FORMULARIO }),
  formHora: (form: string): Teto =>
    ({ chave: `form:${form}`, max: 300, janelaSegundos: 3600, mensagem: MSG_FORMULARIO }),
} as const;

/** true: reservou (pode seguir); false: passou do teto. Lança no erro do banco. */
export type Reservar = (chave: string, max: number, janelaSegundos: number) => Promise<boolean>;

export type ResultadoTetos = { ok: true } | { ok: false; status: 429 | 503; erro: string };

/** Corta em 200 caracteres contando como o `char_length` do banco (sem partir emoji ao meio). */
export function chaveCortada(chave: string): string {
  const letras = Array.from(String(chave ?? ""));
  return letras.length > MAX_CHAVE ? letras.slice(0, MAX_CHAVE).join("") : letras.join("");
}

/**
 * Reserva uma vaga em cada teto, na ordem. Para no primeiro que recusar (os
 * seguintes não gastam vaga). Erro do banco: fechado (503).
 *
 * Regra de ordem para quem chama: o teto mais estreito primeiro. Assim a
 * tentativa recusada não gasta vaga do teto largo: a pessoa que passou do
 * dela não come a cota da empresa, e o IP que passou do dele não come as
 * vagas do formulário (senão um script só trancaria o formulário por uma
 * hora). Em uso: `[iaPessoa, iaPesada, iaEmpresa]` nos pedidos pesados de IA,
 * `[iaPessoa, iaEmpresa]` nos outros, `[envioMinuto, envioHora]` nos envios e
 * `[formIp, formHora]` no formulário.
 */
export async function dentroDosTetos(tetos: Teto[], reservar: Reservar): Promise<ResultadoTetos> {
  for (const teto of tetos) {
    let reservou: boolean;
    try {
      reservou = (await reservar(chaveCortada(teto.chave), teto.max, teto.janelaSegundos)) === true;
    } catch {
      return { ok: false, status: 503, erro: MSG_LIMITE_INDISPONIVEL };
    }
    if (!reservou) return { ok: false, status: 429, erro: teto.mensagem };
  }
  return { ok: true };
}

/** `Reservar` ligado à RPC. Erro ou resposta que não é boolean: lança (o teto fecha). */
export function reservarNoBanco(admin: Pick<ClienteBanco, "rpc">): Reservar {
  return async (chave, max, janelaSegundos) => {
    const { data, error } = await admin.rpc("reservar_pedido_de_token", {
      _chave: chave,
      _max: max,
      _janela_segundos: janelaSegundos,
    });
    if (error) throw erroDoBanco("não reservou o pedido", error);
    if (typeof data !== "boolean") throw new Error("resposta inesperada ao reservar o pedido");
    return data;
  };
}

/** IPv4 normalizado (sem zero à esquerda), ou null. */
function ipv4(v: string): string | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
  if (!m) return null;
  const n = m.slice(1).map(Number);
  return n.every((x) => x <= 255) ? n.join(".") : null;
}

/** Os 8 grupos de 16 bits de um IPv6 (aceita `::` e IPv4 no fim), ou null. */
function gruposIpv6(v: string): number[] | null {
  const partes = v.split("::");
  if (partes.length > 2) return null;
  const ler = (trecho: string, ultimo: boolean): number[] | null => {
    if (trecho === "") return [];
    const itens = trecho.split(":");
    const grupos: number[] = [];
    for (let i = 0; i < itens.length; i++) {
      const item = itens[i];
      if (ultimo && i === itens.length - 1 && item.includes(".")) {
        const v4 = ipv4(item);
        if (!v4) return null;
        const o = v4.split(".").map(Number);
        grupos.push(o[0] * 256 + o[1], o[2] * 256 + o[3]);
      } else if (/^[0-9a-f]{1,4}$/i.test(item)) {
        grupos.push(parseInt(item, 16));
      } else {
        return null;
      }
    }
    return grupos;
  };
  const esquerda = ler(partes[0], partes.length === 1);
  const direita = partes.length === 2 ? ler(partes[1], true) : [];
  if (!esquerda || !direita) return null;
  if (partes.length === 1) return esquerda.length === 8 ? esquerda : null;
  const faltam = 8 - esquerda.length - direita.length;
  if (faltam < 1) return null;
  return [...esquerda, ...new Array<number>(faltam).fill(0), ...direita];
}

/**
 * Chave de IP para o teto, ou null se o valor não for IP. Tira a porta
 * (`1.2.3.4:80`, `[2001:db8::1]:443`). IPv6 vira o bloco /64 (os 4 primeiros
 * grupos, expandidos e em minúsculas, mais `::/64`): uma só conexão recebe um
 * /64 inteiro, e contar endereço por endereço deixaria trocar de IP à vontade.
 * IPv4 escrito como IPv6 (`::ffff:1.2.3.4`) volta a ser IPv4.
 */
export function chaveDoIp(bruto: string | null | undefined): string | null {
  let v = (bruto ?? "").trim();
  if (!v || v.length > 64) return null;
  const portaValida = (p: string | undefined) => p === undefined || Number(p) <= 65535;
  const entreColchetes = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(v);
  const comPorta = entreColchetes ? null : /^([\d.]+):(\d{1,5})$/.exec(v);
  if (entreColchetes) {
    if (!portaValida(entreColchetes[2])) return null;
    v = entreColchetes[1];
  } else if (comPorta) {
    if (!portaValida(comPorta[2])) return null;
    v = comPorta[1];
  }
  if (!entreColchetes) {
    const v4 = ipv4(v);
    if (v4) return v4;
  }
  const g = gruposIpv6(v);
  if (!g) return null;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  }
  return `${g.slice(0, 4).map((x) => x.toString(16).padStart(4, "0")).join(":")}::/64`;
}

/**
 * IP de quem fez o pedido, para a chave do teto: o `cf-connecting-ip`, que a
 * borda da plataforma grava e o cliente não escolhe; senão o 1º valor de
 * `x-forwarded-for` (que o cliente pode mandar, por isso vem depois); senão
 * `x-real-ip`; senão "sem-ip". Valor que não é IP não vale e passa para o
 * próximo header (assim a chave nunca leva texto livre).
 */
export function ipDoPedido(req: Request): string {
  const h = req.headers;
  const primeiro = (h.get("x-forwarded-for") ?? "").split(",")[0];
  return chaveDoIp(h.get("cf-connecting-ip")) ?? chaveDoIp(primeiro) ?? chaveDoIp(h.get("x-real-ip")) ?? "sem-ip";
}
