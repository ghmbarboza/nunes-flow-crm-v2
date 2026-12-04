import { useState } from "react";
import { toast } from "sonner";
import { Botao, Campo, CampoDeEscolha, type Classes } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { channelMeta } from "@/components/whatsapp/ChannelBadge";
import { useActiveChannels } from "@/hooks/useActiveChannels";
import {
  EVENTOS_QUE_PONTUAM, REGRA_REPETIDA, REGRA_REPETIDA_SEM_CANAL, eventoPontua, regraRepetida, rotuloDoEvento,
  useSaveScoringRule, type ScoringRule,
} from "@/hooks/useLeadScoring";
import estilos from "./Pontuacao.module.css";

const s = estilos as Classes<"formulario">;

/** O valor do "Todos os canais" no seletor: o Select do Radix não aceita valor vazio. */
export const TODOS_OS_CANAIS = "todos";

export const ERRO_NOME = "Dê um nome para a regra.";
export const ERRO_PONTOS = "Use um número inteiro diferente de zero.";
export const ERRO_PONTOS_LIMITE = "Use um número entre -1.000 e 1.000.";
/** O maior número de pontos que uma regra dá (ou tira, com o sinal de menos). */
export const LIMITE_DE_PONTOS = 1000;
export const DICA_EVENTO_ANTIGO = "Este evento ainda não pontua. Escolha outro para a regra valer.";

/** A regra que acabou de ser salva: o evento e o canal acham a linha (a dupla é única). */
export type RegraSalva = { id?: string; event_type: string; channel: string | null };

/**
 * O evento pode valer para um canal só. O evento antigo (que ainda não pontua) guarda o
 * canal que tinha: só a IA qualifica sem canal.
 */
function temCanal(evento: string): boolean {
  return EVENTOS_QUE_PONTUAM.find((e) => e.value === evento)?.temCanal ?? true;
}

/**
 * Os pontos digitados: inteiro diferente de zero, sem vírgula nem ponto, entre -1.000 e
 * 1.000 (um número sem limite estouraria a pontuação do contato). Ou o erro do campo.
 */
function lerPontos(texto: string): { pontos: number } | { erro: string } {
  const t = texto.trim();
  if (!/^-?\d+$/.test(t)) return { erro: ERRO_PONTOS };
  const n = Number(t);
  if (n === 0) return { erro: ERRO_PONTOS };
  if (Math.abs(n) > LIMITE_DE_PONTOS) return { erro: ERRO_PONTOS_LIMITE };
  return { pontos: n };
}

/**
 * A janela da regra da pontuação: o nome, o evento, o canal (só no evento que tem canal) e
 * os pontos. Quem abre monta a janela com uma `key` nova a cada abertura: o estado nasce da
 * regra editada (ou vazio) e não se perde quando a lista recarrega com a janela aberta.
 */
export function JanelaDaRegra({
  open,
  onOpenChange,
  regra,
  regras,
  aoSalvar,
}: {
  open: boolean;
  onOpenChange: (aberta: boolean) => void;
  /** A regra editada; null cria uma nova. */
  regra: ScoringRule | null;
  /** As regras da empresa, para conferir a repetida antes de salvar. */
  regras: readonly ScoringRule[];
  aoSalvar?: (salva: RegraSalva) => void;
}) {
  const salvar = useSaveScoringRule();
  const { channels: conectados } = useActiveChannels();

  const [nome, setNome] = useState(regra?.label ?? "");
  const [evento, setEvento] = useState<string>(regra?.event_type ?? EVENTOS_QUE_PONTUAM[0].value);
  const [canal, setCanal] = useState(regra?.channel ?? TODOS_OS_CANAIS);
  const [pontos, setPontos] = useState(regra ? String(regra.points) : "10");
  // Os erros de nome e pontos aparecem depois da primeira tentativa e somem quando corrigidos.
  const [tentou, setTentou] = useState(false);
  const [repetida, setRepetida] = useState(false);

  const comCanal = temCanal(evento);
  // O evento antigo da regra editada fica na lista, desabilitado: o seletor mostra o que
  // está gravado, e salvar sem trocar não muda o evento.
  const eventoAntigo = regra && !eventoPontua(regra.event_type) ? regra.event_type : null;
  // O canal gravado que não está mais conectado continua na lista, senão o seletor ficaria vazio.
  const canais = regra?.channel && !conectados.includes(regra.channel) ? [...conectados, regra.channel] : conectados;

  const erroNome = tentou && !nome.trim() ? ERRO_NOME : undefined;
  const leitura = lerPontos(pontos);
  const erroPontos = tentou && "erro" in leitura ? leitura.erro : undefined;
  const erroQuando = repetida && !comCanal ? REGRA_REPETIDA_SEM_CANAL : undefined;
  const erroCanal = repetida && comCanal ? REGRA_REPETIDA : undefined;
  const dicaQuando = !eventoPontua(evento) ? DICA_EVENTO_ANTIGO : undefined;

  const enviar = async () => {
    // O Enter num campo também envia: com o salvar em curso, não repete.
    if (salvar.isPending) return;
    setTentou(true);
    if (!nome.trim() || !("pontos" in leitura)) return;
    const n = leitura.pontos;
    const channel = comCanal && canal !== TODOS_OS_CANAIS ? canal : null;
    if (regraRepetida(regras, { id: regra?.id, event_type: evento, channel })) {
      setRepetida(true);
      return;
    }
    try {
      await salvar.mutateAsync({ id: regra?.id, label: nome.trim(), event_type: evento, points: n, channel });
    } catch (e) {
      // O que foi digitado fica na janela: é só corrigir e tentar de novo.
      toast.error(e instanceof Error && e.message ? e.message : "Não foi possível salvar a regra. Tente de novo.");
      return;
    }
    // Sem aviso de sucesso: a linha aparece ou muda na lista.
    aoSalvar?.({ id: regra?.id, event_type: evento, channel });
    onOpenChange(false);
  };

  const idEvento = "regra-evento";
  const idCanal = "regra-canal";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="regra-janela">
        <DialogHeader>
          <DialogTitle>{regra ? "Editar regra" : "Nova regra"}</DialogTitle>
          <DialogDescription>A regra soma ou tira pontos do contato quando o evento acontece.</DialogDescription>
        </DialogHeader>
        <form
          className={s.formulario}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void enviar();
          }}
          id="regra-formulario"
        >
          <Campo
            id="regra-nome"
            rotulo="Nome da regra"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Mandou mensagem"
            autoComplete="off"
            erro={erroNome}
            data-testid="regra-nome"
          />
          <CampoDeEscolha id={idEvento} rotulo="Quando" erro={erroQuando} dica={dicaQuando}>
            <Select
              value={evento}
              onValueChange={(v) => {
                setEvento(v);
                setRepetida(false);
              }}
            >
              <SelectTrigger
                id={idEvento}
                className={classesCampo.gatilho}
                aria-invalid={erroQuando ? true : undefined}
                aria-describedby={erroQuando ? `${idEvento}-erro` : dicaQuando ? `${idEvento}-dica` : undefined}
                data-testid="regra-evento"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EVENTOS_QUE_PONTUAM.map((e) => (
                  <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>
                ))}
                {eventoAntigo ? (
                  <SelectItem value={eventoAntigo} disabled>
                    {`${rotuloDoEvento(eventoAntigo)}, ainda não pontua`}
                  </SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
          {comCanal ? (
            <CampoDeEscolha id={idCanal} rotulo="Canal" erro={erroCanal}>
              <Select
                value={canal}
                onValueChange={(v) => {
                  setCanal(v);
                  setRepetida(false);
                }}
              >
                <SelectTrigger
                  id={idCanal}
                  className={classesCampo.gatilho}
                  aria-invalid={erroCanal ? true : undefined}
                  aria-describedby={erroCanal ? `${idCanal}-erro` : undefined}
                  data-testid="regra-canal"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TODOS_OS_CANAIS}>Todos os canais</SelectItem>
                  {canais.map((c) => (
                    <SelectItem key={c} value={c}>{channelMeta(c).label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CampoDeEscolha>
          ) : null}
          <Campo
            id="regra-pontos"
            rotulo="Pontos"
            // Sem inputMode="numeric": no iPhone ele abre o teclado sem o sinal de menos, e
            // o número negativo (tirar pontos) ficaria impossível de digitar.
            type="number"
            step={1}
            min={-LIMITE_DE_PONTOS}
            max={LIMITE_DE_PONTOS}
            largura="curta"
            value={pontos}
            onChange={(e) => setPontos(e.target.value)}
            dica="Use um número negativo para tirar pontos."
            erro={erroPontos}
            data-testid="regra-pontos"
          />
        </form>
        <DialogFooter className="gap-2">
          <Botao variante="contorno" onClick={() => onOpenChange(false)}>
            Cancelar
          </Botao>
          <Botao type="submit" form="regra-formulario" carregando={salvar.isPending} data-testid="regra-salvar">
            {regra ? "Salvar" : "Criar regra"}
          </Botao>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
