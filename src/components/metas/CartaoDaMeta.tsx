import { useId } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { BarraProgresso, Cartao, CartaoTopo, Selo, type Classes } from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import type { MetaComProgresso } from "@/hooks/useSalesGoals";
import { formatCurrency } from "@/lib/format";
import { TIPOS_ATIVIDADE, definicaoDaMetrica, type TipoPeriodo } from "@/lib/metas";
import {
  formatarValorDaMeta, fraseDoRitmo, ritmoDaMeta, rotuloDoPeriodo, seloDoRitmo,
} from "@/lib/metasNaTela";
import { tituloDaMeta } from "./filtroDaTela";
import estilos from "./Metas.module.css";

const s = estilos as Classes<"selos" | "linha" | "valores" | "percentual" | "frase">;
const ICONE_MENU = "mr-2 h-4 w-4";

interface Props {
  meta: MetaComProgresso;
  /** O nome da pessoa ou "Time inteiro". */
  responsavel: string;
  nomeDoFunil: (id: string) => string | undefined;
  /** Os funis já chegaram: antes disso um funil sem nome ainda não é "removido". */
  funisCarregados: boolean;
  /** O dia de Brasília (AAAA-MM-DD), para o ritmo. */
  hoje: string;
  aoEditar: () => void;
  aoExcluir: () => void;
}

/** "Funil Vendas"; "Funil removido" só com os funis carregados; enquanto carregam, "Funil". */
function seloDoFunil(nome: string | undefined, carregados: boolean): string {
  if (nome) return `Funil ${nome}`;
  return carregados ? "Funil removido" : "Funil";
}

/**
 * Uma meta na grade: quem, quando e os filtros; a barra e os valores; e o ritmo (quanto
 * falta e em quantos dias), com o selo "No ritmo" ou "Atrás do ritmo" enquanto ela anda.
 */
export function CartaoDaMeta({ meta, responsavel, nomeDoFunil, funisCarregados, hoje, aoEditar, aoExcluir }: Props) {
  const idTitulo = useId();
  const definicao = definicaoDaMetrica(meta.goal_type);
  const unidade = definicao?.unidade ?? "quantidade";
  const titulo = tituloDaMeta(meta);
  const alvo = Number(meta.target_value);
  const { filtros, progresso: p } = meta;
  const periodo = rotuloDoPeriodo({ tipo: meta.period_kind as TipoPeriodo, inicio: meta.period_start, fim: meta.period_end });

  const nome = meta.name?.trim() ?? "";
  // Com nome, a métrica sai do título e vira selo; com o nome igual a ela, o selo repetiria o título.
  const metricaNoSelo =
    nome && definicao && nome.toLocaleLowerCase("pt-BR") !== definicao.label.toLocaleLowerCase("pt-BR") ? definicao.label : null;
  const selos = [
    metricaNoSelo,
    filtros.pipeline_id ? seloDoFunil(nomeDoFunil(filtros.pipeline_id), funisCarregados) : null,
    filtros.origem ? `Origem ${filtros.origem}` : null,
    filtros.valor_minimo ? `Acima de ${formatCurrency(filtros.valor_minimo)}` : null,
    ...TIPOS_ATIVIDADE.filter((t) => filtros.tipos_atividade?.includes(t.value)).map((t) => t.label),
  ].filter((x): x is string => !!x);

  const ritmo = ritmoDaMeta(meta, meta.realizado, hoje);
  const frase = fraseDoRitmo(ritmo, unidade, hoje);
  const seloRitmo = seloDoRitmo(ritmo);

  const valores =
    meta.realizado === null
      ? `Sem dados no período · meta ${formatarValorDaMeta(unidade, alvo)}`
      : definicao?.menorEMelhor
        ? `Atual ${formatarValorDaMeta(unidade, meta.realizado)} · máximo ${formatarValorDaMeta(unidade, alvo)}`
        : `${formatarValorDaMeta(unidade, meta.realizado)} de ${formatarValorDaMeta(unidade, alvo)}`;

  return (
    <Cartao as="li" ariaLabelledby={idTitulo} data-testid="sales-goal-card">
      <CartaoTopo
        id={idTitulo}
        titulo={titulo}
        apoio={<span data-via-mask>{`${responsavel} · ${periodo}`}</span>}
        acao={
          <MenuDaLinha rotulo={`Ações da meta ${titulo}`} testId="meta-acoes">
            <DropdownMenuItem onSelect={aoEditar} data-testid="meta-editar">
              <Pencil className={ICONE_MENU} strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={aoExcluir} data-testid="meta-excluir">
              <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
              Excluir
            </DropdownMenuItem>
          </MenuDaLinha>
        }
      />

      {selos.length > 0 ? (
        <ul className={s.selos} aria-label="Filtros da meta">
          {selos.map((texto) => (
            <li key={texto}>
              <Selo variante="fato" compacto>{texto}</Selo>
            </li>
          ))}
        </ul>
      ) : null}

      <BarraProgresso valor={p.percentual} rotulo={`Progresso da meta ${titulo}`} espessura="media" />

      <div className={s.linha}>
        <span className={s.valores} data-testid="meta-valores">{valores}</span>
        {p.atingiu ? (
          <Selo tom="menta" compacto>Meta batida</Selo>
        ) : p.semDados ? null : (
          <span className={s.percentual}>{p.percentual}%</span>
        )}
      </div>

      {frase ? (
        <div className={s.linha} data-testid="meta-ritmo">
          <span className={s.frase}>{frase}</span>
          {seloRitmo ? <Selo tom={seloRitmo.tom} compacto>{seloRitmo.texto}</Selo> : null}
        </div>
      ) : null}
    </Cartao>
  );
}
