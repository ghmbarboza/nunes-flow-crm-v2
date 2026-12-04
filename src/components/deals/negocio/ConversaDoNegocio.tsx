import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Aviso, Botao, BotaoLink, EstadoVazio, Esqueleto, type Classes } from "@/components/via";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChannelBadge, channelMeta } from "@/components/whatsapp/ChannelBadge";
import { MessagePanel } from "@/components/whatsapp/MessagePanel";
import type { Conversation } from "@/hooks/useConversations";
import { quandoNaLista } from "@/lib/format";
import { diaDeBrasilia } from "@/lib/painel";
import estilos from "./ConversaDoNegocio.module.css";

const s = estilos as Classes<"aba" | "barra" | "canal" | "quando" | "seletor" | "caixa">;

export interface PropsConversaDoNegocio {
  /** O contato do negócio; null sem contato vinculado. */
  contatoId: string | null;
  /** O nome do contato, para o texto do vazio. */
  nomeDoContato: string | null;
  /** As conversas do contato, a mais recente primeiro (vêm do resumo). */
  conversas: readonly Conversation[];
  carregando: boolean;
  /** A leitura das conversas falhou: diz isso, e não "Nenhuma conversa". */
  falhou: boolean;
  /** "Vincular contato": abre a edição do negócio. */
  aoVincularContato: () => void;
}

/** "WhatsApp · 14:32": o canal e quando foi a última mensagem (sem mensagem, só o canal). */
function rotuloDaConversa(c: Conversation): string {
  const canal = channelMeta(c.channel).label;
  const quando = c.last_message_at ? quandoNaLista(c.last_message_at) : "";
  return quando ? `${canal} · ${quando}` : canal;
}

/** "às 14:32" hoje e "em 17 de nov." nos outros dias (o dia é o de Brasília). */
function quandoFoi(instante: string): string {
  const hoje = diaDeBrasilia(new Date());
  const quando = quandoNaLista(instante, hoje);
  if (!quando) return "";
  return diaDeBrasilia(instante) === hoje ? `às ${quando}` : `em ${quando}`;
}

/**
 * A caixa do painel. Ao montar (a aba Conversa abriu), ela vem inteira para a vista: em
 * 1280 × 800 ela começa perto do fim da tela, e o campo de escrever ficaria abaixo da
 * dobra. Uma vez só: mensagem nova não mexe na rolagem. Já à vista, nada se move.
 */
function CaixaDaConversa({ children }: { children: ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    caixa.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div ref={caixa} className={s.caixa} data-testid="negocio-conversa-caixa">
      {children}
    </div>
  );
}

/** O primeiro nome, para o vazio falar da pessoa ("Nenhuma conversa com Marina ainda"). */
function primeiroNome(nome: string | null): string | null {
  const primeiro = nome?.trim().split(/\s+/)[0];
  return primeiro ? primeiro : null;
}

/**
 * A aba Conversa: o painel das Conversas com a conversa do contato, sem sair do negócio.
 * O `MessagePanel` já mascara o que é da pessoa e tem os botões com `data-via-event`: ele
 * não vai dentro de outro `data-via-mask`.
 */
export function ConversaDoNegocio({
  contatoId,
  nomeDoContato,
  conversas,
  carregando,
  falhou,
  aoVincularContato,
}: PropsConversaDoNegocio) {
  // Só o id escolhido: se a escolhida some da lista, volta para a mais recente.
  const [escolhidaId, setEscolhidaId] = useState<string | null>(null);

  if (!contatoId) {
    return (
      <div data-testid="negocio-conversa" className={s.aba}>
        <EstadoVazio
          forma="cartao"
          oQueFalta="Este negócio não tem contato"
          porQueImporta="Vincule um contato para conversar com ele daqui."
          acao={<Botao onClick={aoVincularContato}>Vincular contato</Botao>}
        />
      </div>
    );
  }

  if (carregando) {
    return (
      <div data-testid="negocio-conversa" className={s.aba} aria-busy="true">
        <Esqueleto forma="bloco" altura={320} rotulo="Carregando a conversa" />
      </div>
    );
  }

  if (falhou) {
    return (
      <div data-testid="negocio-conversa" className={s.aba}>
        <Aviso tom="erro" compacto>
          Não deu para carregar as conversas agora. Tente de novo em instantes.
        </Aviso>
      </div>
    );
  }

  if (conversas.length === 0) {
    const nome = primeiroNome(nomeDoContato);
    return (
      <div data-testid="negocio-conversa" className={s.aba}>
        <EstadoVazio
          forma="cartao"
          oQueFalta={nome ? `Nenhuma conversa com ${nome} ainda` : "Nenhuma conversa com este contato ainda"}
          porQueImporta="Quando o contato mandar mensagem por um canal conectado, a conversa aparece aqui."
          acao={<BotaoLink to="/whatsapp">Abrir as Conversas</BotaoLink>}
        />
      </div>
    );
  }

  const escolhida = conversas.find((c) => c.id === escolhidaId) ?? conversas[0];

  return (
    <div data-testid="negocio-conversa" className={s.aba}>
      <div className={s.barra}>
        {conversas.length > 1 ? (
          <div className={s.seletor}>
            <Select value={escolhida.id} onValueChange={setEscolhidaId}>
              <SelectTrigger aria-label="Conversa" data-testid="negocio-conversa-seletor">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {conversas.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {rotuloDaConversa(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className={s.canal}>
            <ChannelBadge channel={escolhida.channel} showLabel />
            {escolhida.last_message_at ? (
              <span className={s.quando}>Última mensagem {quandoFoi(escolhida.last_message_at)}</span>
            ) : null}
          </div>
        )}
        <BotaoLink
          to={`/whatsapp?conversa=${encodeURIComponent(escolhida.id)}`}
          variante="discreto"
          tamanho="compacto"
          iconeDepois={<ArrowUpRight strokeWidth={1.5} aria-hidden="true" />}
        >
          Abrir nas Conversas
        </BotaoLink>
      </div>
      <CaixaDaConversa>
        {/* A key separa as conversas: o rascunho de uma não passa para a outra. */}
        <MessagePanel key={escolhida.id} conversation={escolhida} provider={escolhida.provider} />
      </CaixaDaConversa>
    </div>
  );
}
