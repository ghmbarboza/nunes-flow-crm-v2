import { useId } from "react";
import { Link } from "react-router-dom";
import { Building2, Mail, MessageCircle, Phone, UserPlus } from "lucide-react";
import type { Contact } from "@/hooks/useContacts";
import { contactName, type Deal } from "@/hooks/useDeals";
import { useDefinicoesDeCampos } from "@/hooks/useCamposPersonalizados";
import { diaDoPrazo } from "@/components/activities/prazo";
import { camposExtras, type CampoDaEdicao } from "@/components/deals/negocio/resumo";
import { dataCurta } from "@/lib/format";
import { pontosPorExtenso } from "@/lib/pontuacao";
import { Avatar, Botao, Cartao, Estado, Recolhivel, cx, type Classes } from "@/components/via";
import estilos from "./DadosDoNegocio.module.css";

const s = estilos as Classes<
  | "dados"
  | "bloco"
  | "maisCampos"
  | "rotulo"
  | "valor"
  | "vazio"
  | "acao"
  | "contato"
  | "pessoa"
  | "nomeECargo"
  | "link"
  | "apoio"
  | "pontuacao"
  | "meios"
  | "meio"
  | "icone"
  | "soParaLeitor"
  | "campos"
  | "campo"
>;

export interface PropsDadosDoNegocio {
  deal: Deal;
  /** O contato completo (cargo, pontuação, telefones); enquanto não chega, vale `deal.contact`. */
  contato: Contact | null;
  /** O nome de quem é o responsável; null sem responsável. */
  responsavel: string | null;
  /** O dia de Brasília ("AAAA-MM-DD"): a previsão vencida compara com ele. */
  hoje: string;
  /** "Vincular contato" e "Vincular empresa": abrem a edição do negócio, com o foco no campo. */
  aoEditar: (campo?: CampoDaEdicao) => void;
}

const ICONE = { size: 14, strokeWidth: 1.5, "aria-hidden": true } as const;

// Só os dígitos: "(11) 99999-0000" e "11999990000" são o mesmo número.
function digitos(telefone: string | null | undefined): string {
  return (telefone ?? "").replace(/\D/g, "");
}

/** A coluna de dados: contato, empresa, responsável, previsão e os campos personalizados. */
export function DadosDoNegocio({ deal, contato, responsavel, hoje, aoEditar }: PropsDadosDoNegocio) {
  const id = useId();
  const { data: definicoes } = useDefinicoesDeCampos("deal");
  const extras = camposExtras(definicoes ?? [], deal.custom_fields);

  // O contato completo só vale se for o do negócio: logo depois de trocar o vínculo,
  // o anterior ainda pode estar em mãos.
  const completo = contato && contato.id === deal.contact_id ? contato : null;
  const recorte = deal.contact;
  const nome = (completo ? contactName(completo) : contactName(recorte)) ?? "Contato sem nome";
  const contatoId = completo?.id ?? recorte?.id ?? deal.contact_id;
  const email = completo ? completo.email : (recorte?.email ?? null);
  const telefone = completo ? completo.phone : (recorte?.phone ?? null);
  const whatsapp = completo ? completo.whatsapp_phone : (recorte?.whatsapp_phone ?? null);
  const mostraWhatsapp = !!whatsapp && digitos(whatsapp) !== digitos(telefone);

  const diaPrevisto = diaDoPrazo(deal.close_date);
  // O dia de hoje ainda não venceu; negócio fechado não vence.
  const vencida = deal.status === "open" && diaPrevisto !== null && diaPrevisto < hoje;

  return (
    // A única máscara do arquivo, na coluna inteira: contato, empresa, responsável e os
    // campos podem ter nome de gente. Aqui dentro não há botão com data-via-event.
    <aside data-testid="negocio-dados" aria-label="Dados do negócio" className={s.dados} data-via-mask>
      <Cartao recheio="compacto" className={s.bloco} ariaLabelledby={`${id}-contato`}>
        <h2 id={`${id}-contato`} className={s.rotulo}>
          Contato
        </h2>
        {deal.contact_id && contatoId ? (
          <div className={s.contato}>
            <div className={s.pessoa}>
              <Avatar nome={nome} src={completo?.avatar_url} tamanho="p" />
              <div className={s.nomeECargo}>
                <Link to={`/contacts/${contatoId}`} className={s.link}>
                  {nome}
                </Link>
                {completo?.title ? <span className={s.apoio}>{completo.title}</span> : null}
              </div>
            </div>
            {completo ? <p className={s.pontuacao}>{pontosPorExtenso(completo.lead_score)}</p> : null}
            {email || telefone || mostraWhatsapp ? (
              <ul className={s.meios}>
                {email ? (
                  <li className={s.meio}>
                    <Mail {...ICONE} className={s.icone} />
                    <span className={s.soParaLeitor}>E-mail: </span>
                    <a href={`mailto:${email}`} className={s.link}>
                      {email}
                    </a>
                  </li>
                ) : null}
                {telefone ? (
                  <li className={s.meio}>
                    <Phone {...ICONE} className={s.icone} />
                    <span className={s.soParaLeitor}>Telefone: </span>
                    <span>{telefone}</span>
                  </li>
                ) : null}
                {mostraWhatsapp ? (
                  <li className={s.meio}>
                    <MessageCircle {...ICONE} className={s.icone} />
                    <span className={s.soParaLeitor}>WhatsApp: </span>
                    <span>{whatsapp}</span>
                  </li>
                ) : null}
              </ul>
            ) : null}
          </div>
        ) : (
          <>
            <p className={s.vazio}>Sem contato vinculado</p>
            <Botao
              variante="discreto"
              tamanho="compacto"
              className={s.acao}
              icone={<UserPlus size={16} strokeWidth={1.5} />}
              onClick={() => aoEditar("contact")}
            >
              Vincular contato
            </Botao>
          </>
        )}
      </Cartao>

      <Cartao recheio="compacto" className={s.bloco} ariaLabelledby={`${id}-empresa`}>
        <h2 id={`${id}-empresa`} className={s.rotulo}>
          Empresa
        </h2>
        {deal.company?.name ? (
          <p className={s.valor}>{deal.company.name}</p>
        ) : (
          <>
            <p className={s.vazio}>Sem empresa vinculada</p>
            <Botao
              variante="discreto"
              tamanho="compacto"
              className={s.acao}
              icone={<Building2 size={16} strokeWidth={1.5} />}
              onClick={() => aoEditar("company")}
            >
              Vincular empresa
            </Botao>
          </>
        )}
      </Cartao>

      <Cartao recheio="compacto" className={s.bloco} ariaLabelledby={`${id}-responsavel`}>
        <h2 id={`${id}-responsavel`} className={s.rotulo}>
          Responsável
        </h2>
        {responsavel ? <p className={s.valor}>{responsavel}</p> : <p className={s.vazio}>Sem responsável</p>}
      </Cartao>

      <Cartao recheio="compacto" className={s.bloco} ariaLabelledby={`${id}-previsao`}>
        <h2 id={`${id}-previsao`} className={s.rotulo}>
          Previsão de fechamento
        </h2>
        {diaPrevisto === null ? (
          <p className={s.vazio}>Não informada</p>
        ) : vencida ? (
          <p className={s.valor}>
            <Estado tom="atencao" rotulo={`Venceu em ${dataCurta(diaPrevisto, hoje)}`} />
          </p>
        ) : (
          <p className={s.valor}>{dataCurta(diaPrevisto, hoje)}</p>
        )}
      </Cartao>

      {extras.length > 0 ? (
        <Recolhivel
          titulo="Mais campos"
          contagem={String(extras.length)}
          className={cx(s.bloco, s.maisCampos)}
          data-testid="negocio-mais-campos"
        >
          <dl className={s.campos}>
            {extras.map((campo) => (
              <div key={campo.chave} className={s.campo}>
                <dt>{campo.rotulo}</dt>
                <dd>{campo.valor}</dd>
              </div>
            ))}
          </dl>
        </Recolhivel>
      ) : null}
    </aside>
  );
}
