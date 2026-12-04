// Regras de rede para tudo que sai do projeto para um endereço que veio de
// fora (uma receita, um manual colado, uma busca na web): só https, nunca
// endereço interno, nem pelo nome (DNS) nem depois de um redirecionamento.
//
// Módulo puro, sem import de Deno nem de outro módulo do projeto: o executor
// de receitas (`receita.ts`) e o manual (`manual.ts`) usam daqui. O DNS entra
// por parâmetro (`resolver`), que a function liga a `Deno.resolveDns`; o
// vitest passa um falso (src/lib/rede.test.ts).

/** Consulta de DNS: os IPs de `host` no registro `tipo`. A function liga a `Deno.resolveDns`. */
export type ResolverDns = (host: string, tipo: "A" | "AAAA") => Promise<string[]>;

/** Tempo máximo de uma consulta de DNS; passou disso, a consulta conta como "não deu para conferir". */
export const TIMEOUT_DNS_MS = 5_000;

/**
 * Serviços de DNS "curinga" que devolvem o IP escrito no próprio nome
 * (`169.254.169.254.nip.io`, `10-0-0-1.sslip.io`). Nenhum sistema de gestão
 * publica a API num deles; recusados pelo nome, mesmo sem DNS.
 */
const DNS_CURINGA = ["nip.io", "sslip.io", "xip.io", "nip.direct", "localtest.me", "lvh.me", "vcap.me", "lacolhost.com", "traefik.me", "fbi.com", "1u.ms", "rebind.it", "rbndr.us"];

// ---------------------------------------------------------------------------
// IPv4
// ---------------------------------------------------------------------------

/** "a.b.c.d" com quatro números de 0 a 255, sem zero à esquerda; senão null. */
function ipv4(h: string): number[] | null {
  const partes = h.split(".");
  if (partes.length !== 4 || partes.some((p) => !/^(0|[1-9]\d{0,2})$/.test(p))) return null;
  const n = partes.map(Number);
  return n.every((x) => x <= 255) ? n : null;
}

/** Faixas que não são internet pública (RFC 6890 e afins). */
function ipv4Interno([a, b, c]: number[]): boolean {
  if (a === 0 || a === 10 || a === 127) return true; // "esta rede", privada, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 169 && b === 254) return true; // link-local (metadados de nuvem)
  if (a === 172 && b >= 16 && b <= 31) return true; // privada
  if (a === 192 && b === 168) return true; // privada
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF, documentação
  if (a === 192 && b === 88 && c === 99) return true; // 6to4 relay
  if (a === 198 && (b === 18 || b === 19)) return true; // testes de rede
  if (a === 198 && b === 51 && c === 100) return true; // documentação
  if (a === 203 && b === 0 && c === 113) return true; // documentação
  return a >= 224; // multicast, reservado, broadcast
}

// ---------------------------------------------------------------------------
// IPv6
// ---------------------------------------------------------------------------

/** IPv6 em 8 grupos de 16 bits (aceita "::" e IPv4 no fim); senão null. */
function ipv6(h: string): number[] | null {
  let t = h.toLowerCase();
  const zona = t.indexOf("%");
  if (zona !== -1) t = t.slice(0, zona); // fe80::1%eth0
  if (!/^[0-9a-f:.]+$/.test(t) || !t.includes(":")) return null;
  // IPv4 no fim (::ffff:169.254.169.254) vira dois grupos.
  const fimV4 = t.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (fimV4) {
    const v4 = ipv4(fimV4[2]);
    if (!v4) return null;
    t = `${fimV4[1]}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const duplo = t.split("::");
  if (duplo.length > 2) return null;
  const grupos = (s: string) => (s ? s.split(":") : []);
  const antes = grupos(duplo[0]);
  const depois = duplo.length === 2 ? grupos(duplo[1]) : [];
  if ([...antes, ...depois].some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  const faltam = 8 - antes.length - depois.length;
  if (duplo.length === 2 ? faltam < 1 : faltam !== 0) return null;
  return [...antes, ...Array(duplo.length === 2 ? faltam : 0).fill("0"), ...depois].map((g) => parseInt(g, 16));
}

/** Os 4 bytes de um IPv4 guardado em dois grupos de 16 bits. */
const v4DosGrupos = (alto: number, baixo: number) => [alto >> 8, alto & 0xff, baixo >> 8, baixo & 0xff];

function ipv6Interno(g: number[]): boolean {
  // ::/80 inteiro: não especificado, loopback, IPv4 compatível e IPv4 mapeado (::ffff:a.b.c.d).
  if (g.slice(0, 5).every((x) => x === 0)) return true;
  if (g[0] === 0x64 && g[1] === 0xff9b) return true; // NAT64 (64:ff9b::/96 e 64:ff9b:1::/48)
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // descarte 100::/64
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo (embute um IPv4)
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentação
  if (g[0] === 0x2002) return ipv4Interno(v4DosGrupos(g[1], g[2])); // 6to4 embute o IPv4
  if ((g[0] & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; // link-local, site-local
  return (g[0] & 0xff00) === 0xff00; // multicast
}

// ---------------------------------------------------------------------------
// Host e endereço
// ---------------------------------------------------------------------------

/** O IP (v4 ou v6) é de rede interna? Texto que não é IP: false. Para o resultado do DNS. */
export function ipInterno(ip: string): boolean {
  const h = ip.trim().replace(/^\[|\]$/g, "");
  const v4 = ipv4(h);
  if (v4) return ipv4Interno(v4);
  const v6 = ipv6(h);
  return v6 ? ipv6Interno(v6) : false;
}

/** O host é um IP escrito literalmente (v4 ou v6)? */
export function ehIp(host: string): boolean {
  const h = host.trim().replace(/^\[|\]$/g, "");
  return ipv4(h) !== null || ipv6(h) !== null;
}

/**
 * O host não pode ser alcançado daqui. Recusa:
 * - nomes de rede interna: `localhost`, sem ponto, `.local`, `.localhost`,
 *   `.internal`, `.lan`, `.home.arpa`, `.intranet`, `.corp`, os de metadados de nuvem;
 * - IPv4 interno (privadas, loopback, link-local, 100.64/10, 198.18/15, documentação,
 *   multicast e reservado) e IPv4 escrito de outro jeito (decimal, hexa, octal, `127.1`);
 * - IPv6 interno, inclusive o que embute um IPv4 (`::ffff:a9fe:a9fe`, NAT64, 6to4, Teredo);
 * - os serviços de DNS curinga (`169.254.169.254.nip.io`) e o nome que traz um
 *   IPv4 interno escrito dentro (`10-0-0-1.algum.dominio`).
 * Domínio público que começa com "fc" ou "fd" (`fcm.googleapis.com`) passa: o
 * teste de prefixo IPv6 só vale para IPv6.
 */
export function enderecoBloqueado(host: string): boolean {
  const h = String(host ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h) return true;
  if (h.includes(":")) {
    const v6 = ipv6(h);
    return v6 ? ipv6Interno(v6) : true; // com ":" e não é IPv6: recusa
  }
  if (h.includes("%") || h.includes("/") || h.includes("\\") || h.includes("@") || /\s/.test(h)) return true;
  // IPv4 em formas que o resolvedor aceita: 2130706433, 0x7f000001, 0177.0.0.1, 127.1.
  const partes = h.split(".");
  if (partes.every((p) => /^(0x[0-9a-f]*|\d+)$/.test(p))) {
    const v4 = ipv4(h);
    return v4 ? ipv4Interno(v4) : true; // forma estranha: recusa
  }
  if (!h.includes(".")) return true; // nome da rede interna
  if (h === "localhost" || /\.(localhost|local|internal|lan|home\.arpa|intranet|corp|localdomain)$/.test(h)) return true;
  if (h === "metadata" || h === "metadata.google.internal" || h === "instance-data" || h.startsWith("metadata.")) return true;
  if (DNS_CURINGA.some((d) => h === d || h.endsWith(`.${d}`))) return true;
  // IPv4 interno escrito dentro do nome: "169.254.169.254.exemplo.com", "10-0-0-1.exemplo.com".
  const pedacos = h.split(/[.-]/);
  for (let i = 0; i + 4 <= pedacos.length; i++) {
    const quatro = pedacos.slice(i, i + 4);
    if (!quatro.every((p) => /^\d{1,3}$/.test(p))) continue;
    const v4 = ipv4(quatro.map(Number).join("."));
    if (v4 && ipv4Interno(v4)) return true;
  }
  return false;
}

/** Confere a URL: https, sem usuário e senha, porta padrão, host público (pelo texto). */
export function conferirEndereco(url: string): { ok: true; url: URL } | { ok: false; erro: string } {
  let u: URL;
  try { u = new URL(String(url ?? "").trim()); } catch { return { ok: false, erro: "O endereço não é válido." }; }
  if (u.protocol !== "https:") return { ok: false, erro: "Só endereço https:// é aceito." };
  if (u.username || u.password) return { ok: false, erro: "Endereço com usuário e senha não é aceito." };
  if (u.port && u.port !== "443") return { ok: false, erro: "Só a porta padrão do https é aceita." };
  if (enderecoBloqueado(u.hostname)) return { ok: false, erro: `Endereço interno não é aceito: ${u.hostname}` };
  return { ok: true, url: u };
}

// ---------------------------------------------------------------------------
// DNS
// ---------------------------------------------------------------------------

export type ResultadoDns =
  | { ok: true; /** false: não deu para conferir (sem resolvedor, consulta falhou ou demorou); passa e fica registrado. */ conferido: boolean; ips: string[] }
  | { ok: false; erro: string; ips: string[] };

let avisouSemResolvedor = false;

function registrar(texto: string) {
  try { console.warn(`[rede] ${texto}`); } catch { /* sem console */ }
}

async function consultar(resolver: ResolverDns, host: string, tipo: "A" | "AAAA", timeoutMs: number): Promise<string[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const prazo = new Promise<null>((r) => { timer = setTimeout(() => r(null), timeoutMs); });
    const ips = await Promise.race([resolver(host, tipo).then((v) => (Array.isArray(v) ? v.map(String) : [])), prazo]);
    return ips;
  } catch {
    return null; // NXDOMAIN, sem registro AAAA, sem permissão: não é recusa
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Confere pelo DNS (A e AAAA) que `host` não aponta para rede interna.
 * - Host que é IP: confere o próprio IP, sem consulta.
 * - Sem `resolver` (o runtime não tem `Deno.resolveDns`): passa, `conferido:
 *   false`, e registra uma vez por isolate.
 * - Consulta que falha ou demora mais que `TIMEOUT_DNS_MS`: aquele registro
 *   não conta; se nenhum dos dois respondeu, passa com `conferido: false` (o
 *   `fetch` falha sozinho se o nome não existir).
 * - Algum IP interno: `{ ok: false }`.
 * Sobra a corrida de "DNS rebinding" (o nome muda entre a conferência e o
 * `fetch`): risco aceito.
 */
export async function conferirDns(host: string, resolver?: ResolverDns | null, timeoutMs = TIMEOUT_DNS_MS): Promise<ResultadoDns> {
  const h = String(host ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (enderecoBloqueado(h)) return { ok: false, erro: `Endereço interno não é aceito: ${h}`, ips: [] };
  if (ehIp(h)) return { ok: true, conferido: true, ips: [h] };
  if (typeof resolver !== "function") {
    if (!avisouSemResolvedor) { avisouSemResolvedor = true; registrar("sem resolvedor de DNS: os nomes não são conferidos (passam)."); }
    return { ok: true, conferido: false, ips: [] };
  }
  const [a, aaaa] = await Promise.all([consultar(resolver, h, "A", timeoutMs), consultar(resolver, h, "AAAA", timeoutMs)]);
  const ips = [...(a ?? []), ...(aaaa ?? [])];
  const interno = ips.find((ip) => ipInterno(ip) || (!ehIp(ip) && ip !== ""));
  if (interno !== undefined) return { ok: false, erro: `${h} aponta para um endereço interno (${interno}).`, ips };
  if (a === null && aaaa === null) {
    registrar(`não deu para conferir o DNS de ${h} (passa).`);
    return { ok: true, conferido: false, ips };
  }
  return { ok: true, conferido: true, ips };
}
