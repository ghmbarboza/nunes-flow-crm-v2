import { ArrowRight, Phone, Plug } from "lucide-react";
import { Aviso, BotaoLink, EstadoVazio } from "@/components/via";
import { useAuth } from "@/hooks/useAuth";
import type { VoiceStatus } from "@/hooks/useVoz";
import { ConectarNumero } from "./ConectarNumero";

const INTEGRACOES = "/settings/integrations?integration=twilio";
const ICONE = { size: 20, strokeWidth: 1.5 } as const;

/**
 * Antes de tudo estar conectado a página não tem o que mostrar: um estado vazio que diz
 * o próximo passo e leva até ele, como no E-mail e no WhatsApp. Passo 1: credenciais em
 * Configurações > Integrações. Passo 2: um número (o agente é sincronizado junto).
 */
export function ConectarVoz({ status }: { status: VoiceStatus }) {
  const { isAdmin } = useAuth();

  if (!status.credentials.ok) {
    return (
      <EstadoVazio
        icone={<Plug {...ICONE} />}
        oQueFalta="Conecte a voz da IA"
        porQueImporta={
          isAdmin
            ? "A IA atende e faz ligações pelo seu número, e cada ligação vira resumo na ficha. Comece pelas credenciais do Twilio e do ElevenLabs."
            : "A IA atende e faz ligações pelo seu número. Peça a um administrador para cadastrar as credenciais do Twilio e do ElevenLabs."
        }
        acao={
          isAdmin ? (
            <BotaoLink to={INTEGRACOES} iconeDepois={<ArrowRight size={18} strokeWidth={1.75} />} data-testid="voz-abrir-integracoes">
              Configurar credenciais
            </BotaoLink>
          ) : null
        }
        className="mx-auto max-w-2xl"
      />
    );
  }

  return (
    <div className="mx-auto grid max-w-2xl gap-5" data-testid="voz-conectar-numero">
      <EstadoVazio
        icone={<Phone {...ICONE} />}
        oQueFalta="Falta conectar um número"
        porQueImporta={
          isAdmin
            ? "As credenciais estão prontas. Importe um número do Twilio ou compre um novo: ele entra no agente de voz na hora."
            : "As credenciais estão prontas. Peça a um administrador para conectar um número."
        }
        acao={
          isAdmin ? (
            <BotaoLink to={INTEGRACOES} variante="contorno" iconeDepois={<ArrowRight size={18} strokeWidth={1.75} />}>
              Rever credenciais
            </BotaoLink>
          ) : null
        }
      />
      {status.agent.last_error ? (
        <Aviso tom="erro" compacto titulo="Último erro ao conectar">
          {status.agent.last_error}
        </Aviso>
      ) : null}
      {isAdmin ? <ConectarNumero empilhado /> : null}
    </div>
  );
}
