import { ChevronLeft, ChevronRight } from "lucide-react";
import { BotaoIcone, Campo, CampoDeEscolha, Segmentado, type Classes } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { rotuloDoPeriodo } from "@/lib/metasNaTela";
import { diaDeBrasilia } from "@/lib/painel";
import {
  TIPOS_PERIODO, deslocarPeriodo, periodoQueContem, type Periodo, type TipoPeriodo,
} from "@/lib/metas";
import estilos from "./Metas.module.css";

const s = estilos as Classes<"periodo" | "setas" | "rotuloPeriodo" | "datas" | "ate">;

// "Personalizado" se chama "Datas" na tela: é o que a pessoa escolhe ali.
const OPCOES = TIPOS_PERIODO.map((t) => ({ valor: t.value, rotulo: t.value === "personalizado" ? "Datas" : t.label }));
// A tela não oferece a semana; a janela, sim.
const OPCOES_DA_TELA = OPCOES.filter((o) => o.valor !== "semana");

interface Props {
  valor: Periodo;
  onChange: (p: Periodo) => void;
  /** tela: o `Segmentado` na barra de filtros · janela: o campo "Período" do formulário. */
  modo: "tela" | "janela";
  testIdPrefix: string;
  /** Só na janela: o erro do período, sob o campo. */
  erro?: string;
}

/**
 * A escolha do período: o tipo (mês, trimestre, semestre, ano, datas e, na janela, semana)
 * e as setas para andar entre períodos; em Datas, o início e o fim.
 */
export function SeletorPeriodo({ valor, onChange, modo, testIdPrefix, erro }: Props) {
  const trocarTipo = (tipo: TipoPeriodo) => {
    if (tipo === valor.tipo) return;
    if (tipo === "personalizado") {
      onChange({ ...valor, tipo });
      return;
    }
    // Com hoje dentro do período aberto, a troca vai para o período de hoje: pelo início,
    // Mês › Trimestre › Mês caía em outubro e Ano › Mês em janeiro. Período passado ou
    // futuro fica nele, pelo primeiro dia.
    const hoje = diaDeBrasilia(new Date());
    const referencia = hoje >= valor.inicio && hoje <= valor.fim ? hoje : valor.inicio;
    onChange(periodoQueContem(tipo, referencia));
  };

  const datas = (
    <div className={s.datas} data-modo={modo}>
      <Campo
        id={`${testIdPrefix}-inicio`}
        rotulo="Início"
        rotuloOculto={modo === "tela"}
        type="date"
        largura="curta"
        value={valor.inicio}
        onChange={(e) => {
          const inicio = e.target.value;
          // O fim não fica antes do início: ele anda junto.
          if (inicio) onChange({ ...valor, inicio, fim: valor.fim < inicio ? inicio : valor.fim });
        }}
        data-testid={`${testIdPrefix}-inicio`}
      />
      {/* No celular o "até" sai da vista e fica para o leitor de tela (Metas.module.css). */}
      {modo === "tela" ? <span className={s.ate}>até</span> : null}
      <Campo
        id={`${testIdPrefix}-fim`}
        rotulo="Fim"
        rotuloOculto={modo === "tela"}
        type="date"
        largura="curta"
        min={valor.inicio}
        value={valor.fim}
        onChange={(e) => {
          const fim = e.target.value;
          if (fim && fim >= valor.inicio) onChange({ ...valor, fim });
        }}
        data-testid={`${testIdPrefix}-fim`}
      />
    </div>
  );

  const setas = (
    <div className={s.setas}>
      <BotaoIcone
        rotulo="Período anterior"
        variante="contorno"
        tamanho="compacto"
        semDica
        icone={<ChevronLeft size={18} strokeWidth={1.75} />}
        onClick={() => onChange(deslocarPeriodo(valor, -1))}
      />
      <span className={s.rotuloPeriodo} aria-live="polite" data-testid={`${testIdPrefix}-rotulo`}>
        {rotuloDoPeriodo(valor)}
      </span>
      <BotaoIcone
        rotulo="Próximo período"
        variante="contorno"
        tamanho="compacto"
        semDica
        icone={<ChevronRight size={18} strokeWidth={1.75} />}
        onClick={() => onChange(deslocarPeriodo(valor, 1))}
      />
    </div>
  );

  const resto = valor.tipo === "personalizado" ? datas : setas;

  if (modo === "tela") {
    return (
      <div className={s.periodo} data-tipo={valor.tipo}>
        <Segmentado<TipoPeriodo>
          rotulo="Tipo de período"
          testId={`${testIdPrefix}-tipo`}
          valor={valor.tipo}
          aoMudar={trocarTipo}
          opcoes={OPCOES_DA_TELA.map((o) => ({ ...o, testId: `${testIdPrefix}-tipo-${o.valor}` }))}
        />
        {resto}
      </div>
    );
  }

  const id = `${testIdPrefix}-tipo`;
  return (
    <CampoDeEscolha id={id} rotulo="Período" erro={erro}>
      <Select value={valor.tipo} onValueChange={(v) => trocarTipo(v as TipoPeriodo)}>
        <SelectTrigger
          id={id}
          className={classesCampo.gatilho}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          data-testid={id}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {OPCOES.map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}
        </SelectContent>
      </Select>
      {resto}
    </CampoDeEscolha>
  );
}
