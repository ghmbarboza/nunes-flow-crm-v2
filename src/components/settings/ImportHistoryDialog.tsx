import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Download, Upload } from "lucide-react";
import { Aviso, Botao, Cartao, CampoDeEscolha } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { s } from "@/components/settings/importacao/estilos";
import { ORIGENS_DAS_CONVERSAS } from "@/components/settings/importacao/textos";
import { plural } from "@/components/importacao/textos";
import { downloadCsv, parseCsv, toCsv } from "@/lib/csv";
import { parseImportRows, type ImportMapping } from "@/lib/conversation-import";
import { useRunConversationImport } from "@/hooks/useConversationImport";

const FIELDS = [
  { key: "phone", label: "Telefone" },
  { key: "date", label: "Data e hora" },
  { key: "direction", label: "Direção (recebida ou enviada)" },
  { key: "content", label: "Mensagem" },
  { key: "name", label: "Nome do contato (opcional)" },
] as const;

const IGNORE = -1;

/** Chuta o campo pelo cabeçalho, sem depender de caixa ou acento. */
function guessField(header: string): (typeof FIELDS)[number]["key"] | null {
  const h = header.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  if (/(telefone|phone|celular|whatsapp|numero)/.test(h)) return "phone";
  if (/(data|date|timestamp|created|hora|sent)/.test(h)) return "date";
  if (/(dire|direction|type|tipo|sender|autor|from)/.test(h)) return "direction";
  if (/(mensagem|message|content|body|texto|text)/.test(h)) return "content";
  if (/(nome|name|contact)/.test(h)) return "name";
  return null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * O assistente das conversas de outro atendimento, em três passos: a origem, o
 * arquivo com as colunas ligadas e a revisão. Tudo em CSV: a ajuda de cada
 * plataforma explica como exportar nesse formato.
 */
export function ImportHistoryDialog({ open, onOpenChange }: Props) {
  const importar = useRunConversationImport();

  const [step, setStep] = useState(1);
  const [source, setSource] = useState<string>("flowcrm_csv");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [lineNumbers, setLineNumbers] = useState<number[]>([]);
  const [mapping, setMapping] = useState<Record<string, number>>({});

  const reset = () => {
    setStep(1);
    setSource("flowcrm_csv");
    setFileName("");
    setHeaders([]);
    setRows([]);
    setLineNumbers([]);
    setMapping({});
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const parsed = parseCsv(await file.text());
    if (parsed.headers.length === 0) {
      toast.error("O arquivo está vazio ou não é um CSV válido.");
      return;
    }
    setFileName(file.name);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    setLineNumbers(parsed.lineNumbers);
    const guessed: Record<string, number> = {};
    parsed.headers.forEach((h, i) => {
      const field = guessField(h);
      if (field && guessed[field] === undefined) guessed[field] = i;
    });
    setMapping(guessed);
  };

  const mappingComplete =
    mapping.phone !== undefined && mapping.phone !== IGNORE &&
    mapping.date !== undefined && mapping.date !== IGNORE &&
    mapping.direction !== undefined && mapping.direction !== IGNORE &&
    mapping.content !== undefined && mapping.content !== IGNORE;

  const parsed = useMemo(() => {
    if (!mappingComplete || rows.length === 0) return null;
    const m: ImportMapping = {
      phone: mapping.phone,
      date: mapping.date,
      direction: mapping.direction,
      content: mapping.content,
      ...(mapping.name !== undefined && mapping.name !== IGNORE ? { name: mapping.name } : {}),
    };
    return parseImportRows(rows, lineNumbers, m);
  }, [rows, lineNumbers, mapping, mappingComplete]);

  // Sem aviso de sucesso: a janela fecha e a importação aparece na lista, com as contas.
  const confirmar = async () => {
    if (!parsed || parsed.conversations.length === 0) return;
    try {
      await importar.mutateAsync({
        sourcePlatform: source,
        fileName,
        conversations: parsed.conversations,
        totalMessages: parsed.totalMessages,
      });
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? `Falha na importação: ${e.message}` : "Falha na importação.");
    }
  };

  const downloadTemplate = () => {
    downloadCsv(
      "modelo-historico-conversas.csv",
      toCsv(
        ["Telefone", "Data", "Direcao", "Mensagem", "Nome"],
        [
          ["5511999998888", "2026-07-01 09:00", "recebida", "Olá, quero saber mais", "Maria Souza"],
          ["5511999998888", "2026-07-01 09:05", "enviada", "Claro! Posso te ajudar…", "Maria Souza"],
        ],
      ),
    );
  };

  const quantas = parsed?.conversations.length ?? 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" data-testid="import-history-dialog">
        <DialogHeader>
          <DialogTitle>Importar conversas · passo {step} de 3</DialogTitle>
          <DialogDescription>
            As conversas importadas entram encerradas, não recebem respostas da IA e ficam fora do tempo de
            resposta e das automações.
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className={s.janela}>
            <fieldset className={s.origens}>
              <legend className={s.legenda}>De onde vêm as conversas?</legend>
              {ORIGENS_DAS_CONVERSAS.map((o) => (
                <label key={o.value} className={s.origem}>
                  <input
                    type="radio"
                    name="import-source"
                    checked={source === o.value}
                    onChange={() => setSource(o.value)}
                    data-testid={`import-source-${o.value}`}
                  />
                  {o.label}
                </label>
              ))}
            </fieldset>

            <Cartao tom="canvas" recheio="compacto" as="div">
              <div className={s.como}>
                <p className={s.comoTitulo}>Como exportar</p>
                <p>
                  <strong>Chatwoot:</strong> em Configurações › Importar/Exportar, use "Exportar conversas" em CSV
                  e envie o arquivo aqui.
                </p>
                <p>
                  <strong>Zendesk e Intercom:</strong> exporte as conversas em CSV pela área de relatórios da
                  plataforma. No próximo passo, você diz qual coluna tem cada informação.
                </p>
                <p>
                  <strong>WhatsApp Web:</strong> não dá para importar direto. O FlowCRM recebe as mensagens na hora
                  pelo canal conectado.
                </p>
              </div>
            </Cartao>

            <Botao
              variante="discreto"
              tamanho="compacto"
              icone={<Download size={18} strokeWidth={1.5} />}
              onClick={downloadTemplate}
              className={s.baixar}
              data-testid="import-history-modelo"
            >
              Baixar a planilha modelo
            </Botao>
          </div>
        )}

        {step === 2 && (
          <div className={s.janela}>
            {headers.length === 0 ? (
              <label className={s.arquivo}>
                <input type="file" accept=".csv,text/csv" className="sr-only" onChange={handleFile} data-testid="import-file" />
                <Upload size={24} strokeWidth={1.5} aria-hidden="true" />
                Escolher arquivo CSV
              </label>
            ) : (
              <>
                <p className={s.nota} data-testid="import-history-arquivo">
                  {fileName}: {plural(rows.length, "linha")}.
                </p>
                <fieldset className={s.mapa}>
                  <legend className={s.legenda}>Qual coluna tem cada informação</legend>
                  {FIELDS.map((field) => {
                    const id = `import-history-coluna-${field.key}`;
                    return (
                      <CampoDeEscolha key={field.key} id={id} rotulo={field.label}>
                        <Select
                          value={String(mapping[field.key] ?? IGNORE)}
                          onValueChange={(v) => setMapping({ ...mapping, [field.key]: Number(v) })}
                        >
                          <SelectTrigger id={id} className={classesCampo.gatilho} data-testid={id}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={String(IGNORE)}>Não usar</SelectItem>
                            {headers.map((h, i) => (
                              <SelectItem key={i} value={String(i)}>{h || `Coluna ${i + 1}`}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </CampoDeEscolha>
                    );
                  })}
                </fieldset>
                {!mappingComplete && (
                  <p className={s.nota} data-testid="import-history-falta">
                    Telefone, data e hora, direção e mensagem são obrigatórios.
                  </p>
                )}

                {/* As primeiras linhas do arquivo, para conferir as colunas. */}
                <div className={s.previa}>
                  <table>
                    <thead>
                      <tr>{headers.map((h, i) => <th key={i}>{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 5).map((row, ri) => (
                        <tr key={ri}>
                          {headers.map((_h, ci) => <td key={ci}>{row[ci]}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {step === 3 && parsed && (
          <div className={s.janela}>
            <Cartao tom="canvas" recheio="compacto" as="div">
              {/* O termo antes do valor, como pede a lista de definições; o número fica em cima pelo CSS. */}
              <dl className={s.numeros} data-testid="import-history-revisao">
                <div className={s.numero}>
                  <dt>conversas</dt>
                  <dd>{parsed.conversations.length}</dd>
                </div>
                <div className={s.numero}>
                  <dt>mensagens</dt>
                  <dd>{parsed.totalMessages}</dd>
                </div>
                <div className={s.numero} data-alerta={parsed.errors.length ? "" : undefined}>
                  <dt>linhas ignoradas</dt>
                  <dd>{parsed.errors.length}</dd>
                </div>
              </dl>
            </Cartao>

            {parsed.errors.length > 0 && (
              <ul className={s.erros}>
                {parsed.errors.slice(0, 15).map((e) => (
                  <li key={e.line}>Linha {e.line}: {e.reason}</li>
                ))}
                {parsed.errors.length > 15 && <li>e mais {parsed.errors.length - 15}…</li>}
              </ul>
            )}

            <Aviso tom="atencao" compacto>
              As conversas importadas entram encerradas e não recebem respostas da IA.
            </Aviso>
          </div>
        )}

        <DialogFooter className="gap-2">
          {step > 1 && (
            <Botao variante="contorno" onClick={() => setStep(step - 1)} disabled={importar.isPending}>Voltar</Botao>
          )}
          {step === 1 && (
            <Botao onClick={() => setStep(2)} data-testid="import-next">Continuar</Botao>
          )}
          {step === 2 && (
            <Botao onClick={() => setStep(3)} disabled={!mappingComplete || rows.length === 0} data-testid="import-next">
              Revisar
            </Botao>
          )}
          {step === 3 && (
            <Botao
              onClick={confirmar}
              disabled={quantas === 0}
              carregando={importar.isPending}
              data-testid="import-confirm"
            >
              {`Importar ${plural(quantas, "conversa")}`}
            </Botao>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
