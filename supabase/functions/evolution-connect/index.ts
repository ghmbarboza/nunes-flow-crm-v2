// Cria/conecta uma instância Evolution e devolve o QR Code para parear o número.
//
// Fluxo:
//  1. Autentica o usuário e resolve a org.
//  2. Cria a instância no servidor Evolution (ou reaproveita a existente/escolhida).
//  3. Registra o webhook via `POST /webhook/set/{instance}` e CONFIRMA com
//     `GET /webhook/find/{instance}` — o objeto `webhook` do `/instance/create`
//     é ignorado silenciosamente pela v2.3, então nunca confiamos nele.
//  4. Busca o QR Code com algumas tentativas em `/instance/connect/{instance}`.
//  5. Persiste a instância em `evolution_configs`.
//
// Só admin da org. A api_key da Evolution fica só no banco — nunca volta ao
// cliente (as colunas de segredo não são legíveis pelo navegador).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { falhaDeAlcance, mensagemServidorInalcancavel } from "../_shared/evolutionAlcance.ts";
import {
  ERRO_CHAVE_RECUSADA, HEADER_TOKEN_WEBHOOK, TEMPO_CONTROLE_MS, erroDoServidor, nomeDeInstanciaValido,
  normalizarServidor, qrDaResposta, rotaDaInstancia,
} from "../_shared/evolution.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const WEBHOOK_EVENTS = ["MESSAGES_UPSERT", "CONNECTION_UPDATE", "QRCODE_UPDATED"];
const QR_TENTATIVAS = 3;
const QR_INTERVALO_MS = 3000;

const AVISO_SEM_QR =
  "O servidor Evolution não está gerando QR Code — isso costuma indicar servidor " +
  "desatualizado ou travado. Peça ao administrador para reiniciar/atualizar o Evolution.";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface EvolutionAlvo {
  server_url: string;
  api_key: string;
  instance_name: string;
}

/**
 * Registra o webhook e confirma a gravação.
 *
 * A v2 exige o objeto aninhado `{ "webhook": { ... } }`; o formato plano é aceito
 * sem erro mas não persiste. Por isso a confirmação via `/webhook/find` é obrigatória.
 */
async function registrarWebhook(
  { server_url, api_key, instance_name }: EvolutionAlvo,
  webhookUrl: string,
  webhookToken: string,
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const headers = { "Content-Type": "application/json", apikey: api_key };

  // O token vai também num header (servidores que suportam `headers` deixam
  // de expor o segredo em logs de URL); o `?token=` na URL segue por
  // compatibilidade. `base64: false`: a mídia é baixada pelo endpoint próprio,
  // e o base64 no payload só inflava cada POST.
  const setResp = await fetch(rotaDaInstancia(server_url, "/webhook/set", instance_name), {
    method: "POST",
    headers,
    body: JSON.stringify({
      webhook: {
        enabled: true,
        url: webhookUrl,
        byEvents: false,
        base64: false,
        events: WEBHOOK_EVENTS,
        headers: { [HEADER_TOKEN_WEBHOOK]: webhookToken },
      },
    }),
    signal: AbortSignal.timeout(TEMPO_CONTROLE_MS),
  });

  if (!setResp.ok) {
    console.error(`[evolution-connect] webhook/set ${setResp.status}: ${(await setResp.text()).slice(0, 300)}`);
    return { ok: false, erro: erroDoServidor("registrar o webhook", setResp.status).erro };
  }

  const findResp = await fetch(rotaDaInstancia(server_url, "/webhook/find", instance_name), { headers, signal: AbortSignal.timeout(TEMPO_CONTROLE_MS) });
  if (!findResp.ok) {
    return {
      ok: false,
      erro: `O servidor não confirmou o webhook (${findResp.status}). Verifique a versão do Evolution.`,
    };
  }

  const found = await findResp.json().catch(() => null);
  const node = found?.webhook ?? found;
  const url: string | undefined = node?.url;
  if (!url || url !== webhookUrl) {
    return {
      ok: false,
      erro:
        "O servidor Evolution aceitou a chamada mas não gravou o webhook. " +
        "Atualize o Evolution (v2.2+) ou registre o webhook manualmente.",
    };
  }

  // URL certa mas desabilitado ou sem MESSAGES_UPSERT = integração muda:
  // conexão "funciona" e nenhuma mensagem chega. Confirmar tudo, não só a URL.
  const enabled = node?.enabled;
  const eventos: string[] = Array.isArray(node?.events) ? node.events : [];
  const faltando = WEBHOOK_EVENTS.filter((e) => !eventos.includes(e));
  // byEvents ligado anexa o nome do evento ao fim da URL (".../messages-upsert"),
  // o que quebra o token na query: tudo passaria a dar 401.
  if (node?.byEvents === true || node?.webhookByEvents === true) {
    return { ok: false, erro: "O servidor gravou o webhook com 'por eventos' ligado (WEBHOOK_GLOBAL_WEBHOOK_BY_EVENTS). Desligue essa opção no servidor e conecte de novo." };
  }
  if (enabled === false || faltando.length > 0) {
    return {
      ok: false,
      erro:
        `O webhook foi gravado mas ficou ${enabled === false ? "desabilitado" : "sem os eventos: " + faltando.join(", ")}. ` +
        "Atualize o Evolution ou registre o webhook manualmente.",
    };
  }

  return { ok: true };
}

/** Tenta obter o QR (e o estado) em `/instance/connect`, com algumas tentativas. */
async function buscarQrCode(
  { server_url, api_key, instance_name }: EvolutionAlvo,
  tentativas = QR_TENTATIVAS,
): Promise<{ qr: string | null; state: string | null }> {
  let state: string | null = null;
  for (let i = 0; i < tentativas; i++) {
    if (i > 0) await dormir(QR_INTERVALO_MS);
    const resp = await fetch(rotaDaInstancia(server_url, "/instance/connect", instance_name), {
      headers: { apikey: api_key },
      signal: AbortSignal.timeout(TEMPO_CONTROLE_MS),
    });
    if (!resp.ok) continue;
    const data = await resp.json().catch(() => null);
    state = data?.instance?.state ?? state;
    const qr = qrDaResposta(data);
    if (qr) return { qr, state };
    if (state === "open") return { qr: null, state };
  }
  return { qr: null, state };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Guardado fora do try para a mensagem de servidor fora do ar dizer qual.
  let servidorAlvo = "";
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Só quem está ativo e aprovado na empresa segue (achado EDGE-CANAIS-3).
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { orgId, ehAdmin } = sessao.usuario;

    // Só admin: quem aponta a instância para um servidor controla todo envio da org.
    if (!ehAdmin) return json({ error: "Apenas administradores podem conectar o WhatsApp." }, 403);

    const body = await req.json().catch(() => ({}));
    const servidor = normalizarServidor(body.server_url ?? "");
    if (!servidor.ok) return json({ error: servidor.erro }, 400);
    const server_url = servidor.url;
    servidorAlvo = server_url;
    const api_key: string = String(body.api_key ?? "").trim();
    const instance_name: string = String(body.instance_name ?? "").trim();
    const display_name: string = String(body.display_name ?? instance_name).trim().slice(0, 80);
    // "create" cria uma instância nova; "existing" reaproveita uma já existente
    // no servidor (escolhida na listagem do wizard).
    const mode: "create" | "existing" = body.mode === "existing" ? "existing" : "create";

    if (!api_key || !instance_name) {
      return json({ error: "Informe a API Key e o nome da instância." }, 400);
    }
    if (!nomeDeInstanciaValido(instance_name)) {
      return json({ error: "Nome da instância: use só letras, números, ponto, hífen e sublinhado (até 64)." }, 400);
    }

    const alvo: EvolutionAlvo = { server_url, api_key, instance_name };

    // O token vai na URL do webhook e é a prova de origem que o evolution-webhook
    // confere. Reconectar a mesma instância mantém o token (e a URL) de antes.
    const { data: existing } = await admin
      .from("evolution_configs")
      .select("id, webhook_token")
      .eq("org_id", orgId)
      .eq("instance_name", instance_name)
      .maybeSingle();
    const webhookToken = (existing?.webhook_token as string | undefined) ??
      crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    const webhookUrl =
      `${Deno.env.get("SUPABASE_URL")}/functions/v1/evolution-webhook?token=${webhookToken}`;

    let qrCode: string | null = null;
    let status = "connecting";
    let state: string | null = null;

    // 1. Cria a instância (o `webhook` aqui é best-effort: a v2.3 ignora).
    //    `groupsIgnore`: mensagens de grupo não são leads e não entram no CRM.
    if (mode === "create") {
      const createResp = await fetch(`${server_url}/instance/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: api_key },
        body: JSON.stringify({
          instanceName: instance_name,
          qrcode: true,
          integration: "WHATSAPP-BAILEYS",
          groupsIgnore: true,
          webhook: {
            enabled: true,
            url: webhookUrl,
            byEvents: false,
            base64: false,
            events: WEBHOOK_EVENTS,
            headers: { [HEADER_TOKEN_WEBHOOK]: webhookToken },
          },
        }),
        signal: AbortSignal.timeout(TEMPO_CONTROLE_MS),
      });

      if (createResp.ok) {
        const created = await createResp.json().catch(() => null);
        qrCode = qrDaResposta(created?.qrcode ?? created);
      } else if (createResp.status === 401) {
        // Ver ERRO_CHAVE_RECUSADA: a chave de instância não cria instância nova,
        // e o JSON cru do servidor não diz isso.
        return json({ error: ERRO_CHAVE_RECUSADA }, 400);
      } else if (createResp.status !== 403 && createResp.status !== 409) {
        console.error(`[evolution-connect] instance/create ${createResp.status}: ${(await createResp.text()).slice(0, 300)}`);
        const e = erroDoServidor("criar a instância", createResp.status);
        return json({ error: e.erro }, e.http);
      }
      // 403/409 = instância já existe: seguimos e reaproveitamos abaixo.
    }

    // 2. Webhook explícito + confirmação (obrigatório: sem ele não chega QR nem mensagem).
    const webhook = await registrarWebhook(alvo, webhookUrl, webhookToken);
    if (!webhook.ok) return json({ error: webhook.erro }, 400);

    // 3. QR Code (com tentativas) quando o create não trouxe.
    if (!qrCode) {
      const resultado = await buscarQrCode(alvo);
      qrCode = resultado.qr;
      state = resultado.state;
      if (state === "open") status = "connected";
    }

    const semQr = !qrCode && status !== "connected";

    // 4. Persiste (upsert por instância dentro da org).
    const record = {
      org_id: orgId,
      server_url,
      api_key,
      instance_name,
      webhook_token: webhookToken,
      display_name,
      qr_code: qrCode,
      status,
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    let instanceId: string;
    if (existing?.id) {
      await admin.from("evolution_configs").update(record).eq("id", existing.id);
      instanceId = existing.id;
    } else {
      const { data: inserted, error } = await admin
        .from("evolution_configs")
        .insert(record)
        .select("id")
        .single();
      if (error) { console.error(`[evolution-connect] insert: ${error.message}`); return json({ error: "A instância conectou, mas não foi salva. Tente de novo." }, 500); }
      instanceId = inserted.id;
    }

    return json({
      instance_id: instanceId,
      qr_code: qrCode,
      status,
      webhook_registered: true,
      warning: semQr ? AVISO_SEM_QR : null,
    });
  } catch (err) {
    if (servidorAlvo && falhaDeAlcance(err)) {
      return json({ error: mensagemServidorInalcancavel(servidorAlvo, err) }, 502);
    }
    if (err instanceof Error && err.name === "TimeoutError") {
      return json({ error: `O servidor Evolution em ${servidorAlvo} não respondeu a tempo. Confira se ele está no ar.` }, 504);
    }
    console.error("[evolution-connect]", err instanceof Error ? err.message : err);
    return json({ error: "Não foi possível conectar agora." }, 500);
  }
});
