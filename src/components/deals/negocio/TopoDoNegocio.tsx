import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Building2, CalendarDays, Mail, MessageCircle, Phone, type LucideIcon } from "lucide-react";
import { Avatar, Estado, type Classes } from "@/components/via";
import { ESTADO_DO_NEGOCIO } from "@/components/deals/negocios";
import type { Contact } from "@/hooks/useContacts";
import type { Deal } from "@/hooks/useDeals";
import { dataCurta, formatCurrency } from "@/lib/format";
import estilos from "./TopoDoNegocio.module.css";

const s = estilos as Classes<
  "topo" | "principal" | "avatar" | "corpo" | "cabeca" | "titulo" | "valor" | "contato" | "item" | "nome" | "icone" | "acoes"
>;

export interface PropsTopoDoNegocio {
  deal: Deal;
  /** O contato completo; enquanto não chega (ou sem contato), vale o recorte do negócio (`deal.contact`). */
  contato: Contact | null;
  /** Tarefas atrasadas do negócio: o alerta aparece só no negócio aberto e com uma ou mais. */
  atrasadas: number;
  /** Dentro da JanelaDoNegocio: o h1 vira o título do Dialog (o Radix liga o aria-labelledby). */
  naJanela: boolean;
  /**
   * Ganho, Perdido ou Reabrir e o "···": montados no NegocioCompleto (a telemetria conta lá).
   * Ficam FORA do `data-via-mask` da linha do contato: dentro, o clique perde o nome.
   */
  acoes: ReactNode;
}

function Titulo({ naJanela, children }: { naJanela: boolean; children: ReactNode }) {
  return naJanela ? <DialogPrimitive.Title asChild>{children}</DialogPrimitive.Title> : <>{children}</>;
}

/** O que a linha do contato lê: o contato completo ou o recorte guardado no negócio. */
type FonteDoContato = Pick<Contact, "first_name" | "last_name" | "email" | "phone" | "whatsapp_phone">;

function limpo(valor: string | null | undefined): string | null {
  return valor?.trim() || null;
}

function nomeDe(fonte: FonteDoContato | null): string | null {
  if (!fonte) return null;
  return [fonte.first_name, fonte.last_name].map(limpo).filter(Boolean).join(" ") || null;
}

function Item({ icone: Icone, children }: { icone: LucideIcon; children: ReactNode }) {
  return (
    <li className={s.item}>
      <Icone className={s.icone} size={14} strokeWidth={1.5} aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

/**
 * O topo do negócio: o contato, o título, o status (`ESTADO_DO_NEGOCIO` com o `Estado` do
 * kit, como na lista de Negócios), o valor, os alertas e as ações.
 */
export function TopoDoNegocio({ deal, contato, atrasadas, naJanela, acoes }: PropsTopoDoNegocio) {
  // O contato completo é o mais novo; o recorte do negócio vale enquanto ele não chega.
  const fonte: FonteDoContato | null = contato ?? deal.contact;
  const nome = nomeDe(fonte);
  const email = limpo(fonte?.email);
  const whatsapp = limpo(fonte?.whatsapp_phone);
  const telefone = whatsapp ?? limpo(fonte?.phone);
  const empresa = limpo(deal.company?.name) ?? limpo(contato?.company?.name);
  const criadoEm = dataCurta(deal.created_at);
  const estado = ESTADO_DO_NEGOCIO[deal.status];

  // Um div, e não um header: na janela (um portal fora do <main>), o header virava a
  // região "banner" da página.
  return (
    <div className={s.topo} data-testid="negocio-topo">
      <div className={s.principal}>
        {nome ? <Avatar nome={nome} src={contato?.avatar_url} tamanho="g" className={s.avatar} /> : null}
        <div className={s.corpo}>
          <div className={s.cabeca}>
            <Titulo naJanela={naJanela}>
              <h1 className={s.titulo}>{deal.title}</h1>
            </Titulo>
            <Estado tom={estado.tom} rotulo={estado.rotulo} />
            {/* Negócio fechado não pede ação: sem alerta de tarefa. */}
            {deal.status === "open" && atrasadas > 0 ? (
              <Estado tom="erro" rotulo={atrasadas === 1 ? "1 tarefa atrasada" : `${atrasadas} tarefas atrasadas`} />
            ) : null}
          </div>
          <p className={s.valor} data-testid="deal-value">
            {formatCurrency(deal.value, deal.currency)}
          </p>
          {/* A única máscara do arquivo: nome, e-mail e telefone não vão para a telemetria. */}
          <ul className={s.contato} data-via-mask data-testid="negocio-topo-contato">
            {nome ? <li className={`${s.item} ${s.nome}`}>{nome}</li> : null}
            {email ? <Item icone={Mail}>{email}</Item> : null}
            {telefone ? <Item icone={whatsapp ? MessageCircle : Phone}>{telefone}</Item> : null}
            {empresa ? <Item icone={Building2}>{empresa}</Item> : null}
            {criadoEm ? <Item icone={CalendarDays}>Criado em {criadoEm}</Item> : null}
          </ul>
        </div>
      </div>
      {/* Fora da máscara: o clique nas ações leva o nome para a telemetria. */}
      <div className={s.acoes}>{acoes}</div>
    </div>
  );
}
