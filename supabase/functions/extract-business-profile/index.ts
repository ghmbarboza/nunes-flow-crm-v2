// Entende o negócio a partir de UMA resposta livre da conversa de configuração.
//
// A pessoa conta do negócio do jeito dela ("Somos a Clínica Sorriso, fazemos
// implantes e ortodontia para adultos que adiaram o tratamento…") e aqui isso
// vira os campos que o resto da plataforma usa: nome, setor, modelo, o que
// vende, para quem, problema resolvido e tom. É o que permite a conversa ter
// três perguntas em vez de dez.
//
// NÃO INVENTA: o que não está no texto volta vazio, e a tela segue com o que
// tem. NÃO PERSISTE: quem grava é a conversa, depois de contar o que entendeu.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { chamarIA, ErroIA, extrairJson } from "../_shared/ai.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const SETORES = ["imobiliario", "saude", "educacao", "varejo", "servicos", "tecnologia", "juridico", "financeiro", "alimentacao", "beleza"];
const MODELOS = ["b2b", "b2c", "b2b2c", "mixed"];
const TONS = ["profissional", "consultivo", "amigavel", "tecnico", "descontraido"];
const MIN_CHARS = 10;
const MAX_CHARS = 2000;

export interface PerfilExtraido {
  name: string;
  business_sector: string;
  business_model: string;
  business_description: string;
  target_audience: string;
  main_problem_solved: string;
  brand_tone: string;
}

function promptDeExtracao(texto: string): string {
  return `Uma pessoa descreveu o próprio negócio para configurar um CRM com atendente de IA. O texto dela:

«${texto}»

Extraia um JSON com estes campos, em português brasileiro:
- "name": o nome da empresa, se aparecer no texto; senão "".
- "business_sector": um de ${SETORES.join(", ")}; se nenhum servir, "outro:<descrição de 1 a 4 palavras>" (ex.: "outro:pet shop").
- "business_model": "b2b" (vende para empresas), "b2c" (para pessoas), "b2b2c" (para empresas que atendem pessoas) ou "mixed" (os dois). Na dúvida, "mixed".
- "business_description": em UMA frase, até 300 caracteres, na voz da empresa ("Vendemos…", "Somos…"): o que vende e para quem.
- "target_audience": em uma frase, até 200 caracteres: quem é o cliente típico (perfil, momento, região se houver).
- "main_problem_solved": em uma frase, até 200 caracteres: o problema que resolve para o cliente / o que o cliente ganha.
- "brand_tone": um de ${TONS.join(", ")}, inferido do jeito de escrever e do setor; na dúvida, "consultivo".

REGRAS
- Não invente fatos, números, regiões, prêmios ou capacidades que não estejam no texto. Campo sem informação no texto fica "".
- Mantenha as palavras da pessoa sempre que possível; só organize.
- Sem markdown, sem comentários.

Responda SOMENTE com o JSON, neste formato:
{"name":"","business_sector":"","business_model":"","business_description":"","target_audience":"","main_problem_solved":"","brand_tone":""}`;
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Valida e normaliza o que o modelo devolveu: nada fora das listas passa. */
function normalizar(p: Record<string, unknown>): PerfilExtraido {
  const setorCru = texto(p.business_sector, 80).toLowerCase();
  const setor = SETORES.includes(setorCru)
    ? setorCru
    : setorCru.startsWith("outro:") && setorCru.slice(6).trim()
      ? `outro:${texto(setorCru.slice(6), 60)}`
      : "";
  const modelo = texto(p.business_model, 10).toLowerCase();
  const tom = texto(p.brand_tone, 20).toLowerCase();
  return {
    name: texto(p.name, 120),
    business_sector: setor,
    business_model: MODELOS.includes(modelo) ? modelo : "",
    business_description: texto(p.business_description, 300),
    target_audience: texto(p.target_audience, 200),
    main_problem_solved: texto(p.main_problem_solved, 200),
    brand_tone: TONS.includes(tom) ? tom : "",
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Recurso pago de IA: exige conta ativa e aprovada. A org vem do perfil,
    // para as chaves próprias da organização entrarem na frente da fila.
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { userId, orgId } = sessao.usuario;

    const body = await req.json().catch(() => ({}));
    const descricao = texto(body?.texto, MAX_CHARS);
    if (descricao.length < MIN_CHARS) return json({ error: "Conte um pouco mais sobre o negócio para eu entender." }, 400);

    // Pedido válido: só agora gasta uma vaga do teto de IA (pessoa e empresa).
    const teto = await dentroDosTetos([TETOS.iaPessoa(orgId, userId), TETOS.iaEmpresa(orgId)], reservarNoBanco(admin));
    if (!teto.ok) return json({ error: teto.erro }, teto.status);

    const { texto: resposta } = await chamarIA({
      organizacao: { admin, orgId },
      tarefa: "estruturado",
      maxTokens: 800,
      messages: [{ role: "user", content: promptDeExtracao(descricao) }],
    });
    const parsed = extrairJson(resposta);
    if (!parsed) return json({ error: "A IA não devolveu o perfil no formato esperado. Tente de novo." }, 502);

    return json({ ok: true, perfil: normalizar(parsed) });
  } catch (err) {
    if (err instanceof ErroIA) return json({ error: err.publico }, err.status);
    return json({ error: err instanceof Error ? err.message : "Erro inesperado" }, 500);
  }
});
