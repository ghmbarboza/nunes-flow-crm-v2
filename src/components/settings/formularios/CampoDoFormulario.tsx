import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { BotaoIcone, Campo, CampoDeEscolha } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CaptureField, CaptureFieldType } from "@/hooks/useCaptureForms";
import { FIELD_TYPE_LABELS, SHOW_WHEN_LABELS, type ShowWhenOp } from "@/lib/formRules";
import { s } from "../funil/estilos";
import { COM_OPCOES, separarOpcoes } from "./textos";

const SEMPRE = "__sempre__";
const TIPOS = (Object.keys(FIELD_TYPE_LABELS) as CaptureFieldType[]).map((value) => ({ value, label: FIELD_TYPE_LABELS[value] }));
// Junta as opções para comparar (uma opção nunca tem quebra de linha: vem de um campo de uma linha).
const SEPARADOR = "\n";

type Props = {
  campo: CaptureField;
  indice: number;
  /** Todos os campos do formulário: a condição escolhe um dos outros. */
  campos: CaptureField[];
  aoMudar: (patch: Partial<CaptureField>) => void;
  aoMover: (direcao: -1 | 1) => void;
  aoRemover: () => void;
};

/**
 * Um campo no construtor do formulário: rótulo, chave, tipo, opções, texto de apoio, a
 * condição para aparecer e se é obrigatório. Bloco recuado dentro da janela (sem sombra).
 */
export function CampoDoFormulario({ campo, indice: i, campos, aoMudar, aoMover, aoRemover }: Props) {
  const nome = campo.label.trim() || `nº ${i + 1}`;
  const id = (parte: string) => `cf-campo-${i}-${parte}`;
  const condicao = campo.show_when ?? null;

  return (
    <li data-testid={`campo-${i}`}>
      <div className={s.campoDoForm} role="group" aria-labelledby={id("titulo")}>
        <div className={s.campoTopo}>
          <p id={id("titulo")} className={s.campoNome}>
            Campo {i + 1}
            {campo.label.trim() ? `: ${campo.label.trim()}` : ""}
          </p>
          <div className={s.campoBotoes}>
            <BotaoIcone
              rotulo={`Subir o campo "${nome}"`}
              variante="discreto"
              tamanho="compacto"
              icone={<ArrowUp size={18} strokeWidth={1.5} />}
              disabled={i === 0}
              onClick={() => aoMover(-1)}
            />
            <BotaoIcone
              rotulo={`Descer o campo "${nome}"`}
              variante="discreto"
              tamanho="compacto"
              icone={<ArrowDown size={18} strokeWidth={1.5} />}
              disabled={i === campos.length - 1}
              onClick={() => aoMover(1)}
            />
            <BotaoIcone
              rotulo={`Remover o campo "${nome}"`}
              variante="discreto"
              tamanho="compacto"
              icone={<Trash2 size={18} strokeWidth={1.5} />}
              onClick={aoRemover}
            />
          </div>
        </div>

        <div className={s.grade} data-colunas="3">
          <Campo
            id={id("rotulo")}
            rotulo="Rótulo"
            placeholder="Ex.: Empresa"
            autoComplete="off"
            value={campo.label}
            onChange={(e) => aoMudar({ label: e.target.value })}
          />
          <Campo
            id={id("chave")}
            rotulo="Chave"
            placeholder="empresa"
            autoComplete="off"
            spellCheck={false}
            value={campo.key}
            onChange={(e) => aoMudar({ key: e.target.value })}
          />
          <CampoDeEscolha id={id("tipo")} rotulo="Tipo">
            <Select value={campo.type} onValueChange={(v) => aoMudar({ type: v as CaptureFieldType })}>
              <SelectTrigger id={id("tipo")} className={classesCampo.gatilho} data-testid={`campo-tipo-${i}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIPOS.map((t) => (
                  <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
        </div>

        {COM_OPCOES.includes(campo.type) && (
          <CampoOpcoes id={id("opcoes")} opcoes={campo.options ?? []} aoMudar={(options) => aoMudar({ options })} testId={`campo-opcoes-${i}`} />
        )}
        {campo.type === "hidden" ? (
          <Campo
            id={id("valor")}
            rotulo="Valor fixo"
            dica="Vai junto em todo envio, sem aparecer para quem preenche."
            autoComplete="off"
            value={campo.value ?? ""}
            onChange={(e) => aoMudar({ value: e.target.value })}
          />
        ) : (
          <Campo
            id={id("apoio")}
            rotulo="Texto de apoio (opcional)"
            autoComplete="off"
            value={campo.help ?? ""}
            onChange={(e) => aoMudar({ help: e.target.value })}
          />
        )}

        <div className={s.grade} data-colunas="3">
          <CampoDeEscolha id={id("condicao")} rotulo="Mostrar quando">
            <Select
              value={condicao?.field ?? SEMPRE}
              onValueChange={(v) =>
                aoMudar({ show_when: v === SEMPRE ? null : { field: v, op: condicao?.op ?? "eq", value: condicao?.value ?? "" } })
              }
            >
              <SelectTrigger id={id("condicao")} className={classesCampo.gatilho} data-testid={`campo-condicao-${i}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEMPRE}>Sempre</SelectItem>
                {campos
                  .filter((outro, j) => j !== i && outro.key.trim())
                  .map((outro) => (
                    <SelectItem key={outro.key} value={outro.key}>{outro.label || outro.key}</SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
          {condicao && (
            <CampoDeEscolha id={id("operador")} rotulo="Condição">
              <Select value={condicao.op} onValueChange={(v) => aoMudar({ show_when: { ...condicao, op: v as ShowWhenOp } })}>
                <SelectTrigger id={id("operador")} className={classesCampo.gatilho}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SHOW_WHEN_LABELS) as ShowWhenOp[]).map((op) => (
                    <SelectItem key={op} value={op}>{SHOW_WHEN_LABELS[op]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
          )}
          {condicao && condicao.op !== "not_empty" && (
            <Campo
              id={id("condicao-valor")}
              rotulo="Valor"
              autoComplete="off"
              value={condicao.value ?? ""}
              onChange={(e) => aoMudar({ show_when: { ...condicao, value: e.target.value } })}
              data-testid={`campo-condicao-valor-${i}`}
            />
          )}
        </div>

        <div className={s.interruptorCurto}>
          {/* O nome lido diz de qual campo é o interruptor; o texto ao lado é o curto. */}
          <Switch
            id={id("obrigatorio")}
            aria-label={`Tornar o campo "${nome}" obrigatório`}
            checked={campo.required}
            onCheckedChange={(v) => aoMudar({ required: v })}
          />
          <label htmlFor={id("obrigatorio")}>Obrigatório</label>
        </div>
      </div>
    </li>
  );
}

/**
 * As opções de uma lista, separadas por vírgula. O texto digitado fica como está (com a
 * vírgula e o espaço do fim) enquanto a pessoa escreve; o que sobe é a lista já separada.
 * Sem isso, a vírgula e o espaço sumiam a cada tecla e não dava para digitar "Plano anual".
 */
function CampoOpcoes({ id, opcoes, aoMudar, testId }: { id: string; opcoes: string[]; aoMudar: (opcoes: string[]) => void; testId: string }) {
  const [texto, setTexto] = useState(opcoes.join(", "));
  const juntas = opcoes.join(SEPARADOR);
  // Mudança de fora (o campo trocou de lugar): o texto acompanha.
  useEffect(() => {
    setTexto((atual) => (separarOpcoes(atual).join(SEPARADOR) === juntas ? atual : juntas.split(SEPARADOR).filter(Boolean).join(", ")));
  }, [juntas]);
  return (
    <Campo
      id={id}
      rotulo="Opções"
      dica="Separadas por vírgula. Ex.: Plano mensal, Plano anual"
      autoComplete="off"
      value={texto}
      onChange={(e) => {
        setTexto(e.target.value);
        aoMudar(separarOpcoes(e.target.value));
      }}
      data-testid={testId}
    />
  );
}
