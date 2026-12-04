import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { Botao, CampoDeEscolha, Cartao, CartaoTopo } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { s } from "@/components/importacao/estilos";
import { ModeloDaPlanilha } from "@/components/importacao/ModeloDaPlanilha";
import { AvisoDemo, ErroAoComecar, EsperaDoMotor, PreviaDoFunil } from "@/components/importacao/pecas";
import {
  TEXTO_AJUDA_PLANILHA_CONFIGURACOES, TEXTO_AJUDA_PLANILHA_ONBOARDING, TEXTO_DEPARA_PLANILHA, TEXTO_ETAPAS_DEMAIS, TEXTO_FUNIL_COM_NEGOCIOS, TEXTO_MARQUE_AS_COLUNAS,
  TEXTO_NAO_RECONHECIDA, TEXTO_SEM_CAMPO_EXTRA, TEXTO_TITULO_DO_CONTATO, TEXTO_TROCAR_TIPO, chaveDaOrigem, plural, textoDoDestino,
  textoDoErroAoComecar, textoDoTipo, totaisDoResumo,
} from "@/components/importacao/textos";
import { usePlanoNoMotor } from "@/components/importacao/usePlanoNoMotor";
import { parseCsv } from "@/lib/csv";
import { useStages } from "@/hooks/useDeals";
import {
  CAMPOS_POR_ENTIDADE, CUSTOM_PREFIX, IGNORAR, IMPORT_KIND_LABELS, amostraDaColuna, comTituloDoContato, destinosDasColunas, faltaIdentificador,
  identificarPlanilha, mapearComo, rotuloDaColuna, sugerirEtapa, valoresDistintos, type ImportKind, type ImportSource, type PlanilhaIdentificada,
} from "@/lib/importacao";
import { funilDaPlanilha } from "@/lib/importacaoFunil";
import type { EstadoDaImportacao, PlanoDaPlanilha } from "@/lib/importacaoTipos";

const NAO_MAPEAR = "__none__";
// O gatilho do "trocar" numa coluna desmarcada: abre sem valor, e o Radix mostra isto.
const CONVITE_DO_TROCAR = "Escolha o campo";
const TODOS_OS_TIPOS = Object.keys(IMPORT_KIND_LABELS) as ImportKind[];
// Atividades dependem de contatos e negócios já no CRM: ficam para Configurações.
const TIPOS_DO_ONBOARDING: ImportKind[] = ["contacts", "companies", "deals"];

/**
 * O campo extra de cada coluna, com a chave que só ela tem (lida como se nada
 * fosse reconhecido): trocar uma coluna para o campo extra nunca colide com outra.
 */
function camposExtras(headers: string[], kind: ImportKind): Record<number, string> {
  return kind === "activities" ? {} : destinosDasColunas(headers, kind, {});
}

/** O destino de cada coluna e as que já vêm marcadas (as reconhecidas). */
function leitura(headers: string[], { kind, mapping }: PlanilhaIdentificada): { destinos: Record<number, string>; marcadas: Set<number> } {
  const extras = camposExtras(headers, kind);
  const destinos = destinosDasColunas(headers, kind, mapping);
  // O campo extra da coluna é sempre o dela: o mesmo que o "trocar" oferece.
  headers.forEach((_, i) => {
    if (destinos[i]?.startsWith(CUSTOM_PREFIX) && extras[i]) destinos[i] = extras[i];
  });
  const marcadas = new Set(headers.map((_, i) => i).filter((i) => (mapping[i] ?? IGNORAR) !== IGNORAR));
  return { destinos, marcadas };
}

/**
 * O assistente da planilha (Arquivo → Colunas → Resultado), o mesmo em
 * Configurações › Importação e nos Primeiros passos. O tipo e as colunas são
 * reconhecidos pela fundação (`identificarPlanilha`); a pessoa marca o que quer
 * trazer. Ele monta o plano e entrega em `onConfirmar`; quem usa decide o que roda.
 */
export interface PropsImportadorPlanilha {
  modo: "configuracoes" | "onboarding";
  /** Os tipos que a planilha pode ser. Onboarding: contatos, empresas e negócios. Padrão: todos. */
  tipos?: ImportKind[];
  /**
   * Onboarding sem negócios na empresa: a coluna de etapa dos negócios vira o
   * funil (prévia "Seu funil vai ficar assim: …", sem de/para) e o plano leva
   * `funil`. Fora disso, o de/para de hoje e `funil: null`.
   */
  funilLivre?: boolean;
  /** Há dados de exemplo: o passo Colunas avisa que eles saem antes de os seus entrarem. */
  avisoDemo?: boolean;
  /**
   * O plano pronto ("Importar N linhas" em Configurações; "Importar e seguir" no
   * onboarding). Erro lançado aparece na tela e o botão volta.
   */
  onConfirmar: (plano: PlanoDaPlanilha) => Promise<void> | void;
  /** O estado do motor: andamento e resultado no passo final (Configurações). */
  estado?: EstadoDaImportacao;
  /** Onboarding: "Voltar" no primeiro passo (volta para a escolha). */
  onVoltar?: () => void;
}

export function ImportadorPlanilha({ modo, tipos, funilLivre = false, avisoDemo = false, onConfirmar, estado, onVoltar }: PropsImportadorPlanilha): JSX.Element | null {
  const onboarding = modo === "onboarding";
  const oferecidos = tipos?.length ? tipos : onboarding ? TIPOS_DO_ONBOARDING : TODOS_OS_TIPOS;
  const { data: stages } = useStages();

  const [passo, setPasso] = useState<1 | 2>(1);
  const [kind, setKind] = useState<ImportKind>(oferecidos.includes("contacts") ? "contacts" : oferecidos[0]);
  const [source, setSource] = useState<ImportSource>("csv");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [lineNumbers, setLineNumbers] = useState<number[]>([]);
  // Campo do catálogo, `custom:<chave>` ou IGNORAR, por coluna; só as marcadas entram.
  const [destinos, setDestinos] = useState<Record<number, string>>({});
  const [marcadas, setMarcadas] = useState<Set<number>>(() => new Set());
  // A coluna com o "trocar" aberto.
  const [trocando, setTrocando] = useState<number | null>(null);
  // A coluna cujo "trocar" acabou de fechar: o foco volta para o botão dela.
  const voltarFocoPara = useRef<number | null>(null);
  const listaRef = useRef<HTMLUListElement>(null);
  const grupoDoTipoRef = useRef<HTMLDivElement>(null);
  const idBase = useId();
  // Só o que a pessoa escolheu no de/para; o resto vem da sugestão (calculada).
  const [escolhasDeEtapa, setEscolhasDeEtapa] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Configurações: o plano entregue, acompanhado no motor até o fim.
  const plano = usePlanoNoMotor(estado);
  // Onboarding: o plano foi entregue e quem usa segue adiante; o botão não volta.
  const [entregue, setEntregue] = useState(false);

  const campos = CAMPOS_POR_ENTIDADE[kind];
  const extras = useMemo(() => camposExtras(headers, kind), [headers, kind]);
  const rotulos = useMemo(() => headers.map((h, i) => rotuloDaColuna(h, i)), [headers]);
  // O que vai no plano: coluna desmarcada não entra.
  const efetivo = useMemo(() => {
    const m: Record<number, string> = {};
    headers.forEach((_, i) => { m[i] = marcadas.has(i) ? destinos[i] ?? IGNORAR : IGNORAR; });
    return m;
  }, [headers, marcadas, destinos]);
  const colunaEtapa = useMemo(() => {
    const achada = Object.entries(efetivo).find(([, campo]) => campo === "stage");
    return achada ? Number(achada[0]) : null;
  }, [efetivo]);
  const etapasOrigem = useMemo(() => (kind === "deals" && colunaEtapa !== null ? valoresDistintos(rows, colunaEtapa) : []), [kind, colunaEtapa, rows]);
  // O funil que vem da planilha: só no onboarding sem negócios, com a coluna de etapa marcada.
  const funil = useMemo(
    () => (funilLivre && kind === "deals" && colunaEtapa !== null ? funilDaPlanilha(rows, colunaEtapa) : null),
    [funilLivre, kind, colunaEtapa, rows],
  );
  // null com a coluna preenchida é coluna com etapas demais; coluna vazia não pede aviso.
  const etapasDemais = funilLivre && funil === null && etapasOrigem.length > 0;
  // O de/para: a escolha da pessoa, ou a sugestão pelo nome.
  const mapaEtapas = useMemo(() => {
    const mapa: Record<string, string> = {};
    for (const nome of etapasOrigem) {
      if (nome in escolhasDeEtapa) mapa[nome] = escolhasDeEtapa[nome];
      else {
        const s = stages?.length ? sugerirEtapa(nome, stages) : null;
        if (s) mapa[nome] = s;
      }
    }
    return mapa;
  }, [etapasOrigem, escolhasDeEtapa, stages]);
  const falta = useMemo(() => (headers.length ? faltaIdentificador(kind, efetivo) : null), [headers, kind, efetivo]);
  const camposMarcados = Object.values(efetivo);
  const tituloDoContato = kind === "deals" && camposMarcados.includes("contact_name") && !camposMarcados.includes("title");

  const motorOcupado = estado?.fase === "rodando";
  const resultado = plano.fim?.fase === "concluida" ? plano.fim.resumo : null;

  const aplicar = (lida: PlanilhaIdentificada, cabecalhos: string[]) => {
    const { destinos: d, marcadas: m } = leitura(cabecalhos, lida);
    setKind(lida.kind);
    setSource(lida.source);
    setDestinos(d);
    setMarcadas(m);
    setTrocando(null);
    setEscolhasDeEtapa({});
    setErro(null);
  };

  const lerArquivo = async (file: File | undefined) => {
    if (!file) return;
    const texto = await file.text();
    const parsed = parseCsv(texto);
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      toast.error("O arquivo está vazio ou sem cabeçalho.");
      return;
    }
    setFileName(file.name);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    setLineNumbers(parsed.lineNumbers);
    aplicar(identificarPlanilha(parsed.headers, oferecidos), parsed.headers);
    plano.esquecer();
    setPasso(2);
  };

  // Outra leitura da mesma planilha: as escolhas feitas na anterior não valem.
  const trocarTipo = (novo: ImportKind) => {
    if (novo === kind) return;
    aplicar(mapearComo(headers, novo), headers);
  };

  // Uma coluna por campo do catálogo: marcar `i` com `campo` tira a outra marcada
  // com o mesmo campo. Campo extra é só da coluna e nunca colide.
  const marcarCom = (i: number, campo: string): Set<number> => {
    const m = new Set(marcadas);
    if (campo !== IGNORAR && !campo.startsWith(CUSTOM_PREFIX)) {
      for (const j of m) if (j !== i && destinos[j] === campo) m.delete(j);
    }
    m.add(i);
    return m;
  };

  const marcar = (i: number, ligada: boolean) => {
    if (ligada) {
      setMarcadas(marcarCom(i, destinos[i] ?? IGNORAR));
      return;
    }
    const m = new Set(marcadas);
    m.delete(i);
    setMarcadas(m);
  };

  // O select sai da tela ao fechar: sem isto o foco cairia no body e o próximo Tab
  // recomeçaria do topo da página.
  const fecharTrocar = (i: number) => {
    voltarFocoPara.current = i;
    setTrocando(null);
  };

  useEffect(() => {
    const i = voltarFocoPara.current;
    if (trocando !== null || i === null) return;
    voltarFocoPara.current = null;
    listaRef.current?.querySelector<HTMLElement>(`[data-testid="import-trocar-${i}"]`)?.focus();
  }, [trocando]);

  const escolherDestino = (i: number, campo: string) => {
    setDestinos({ ...destinos, [i]: campo });
    setMarcadas(marcarCom(i, campo));
    fecharTrocar(i);
  };

  // Grupo de rádio: as setas escolhem o tipo vizinho e levam o foco junto.
  const setaNoTipo = (e: KeyboardEvent<HTMLButtonElement>, k: ImportKind) => {
    const passoDaSeta = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!passoDaSeta) return;
    e.preventDefault();
    const n = oferecidos.length;
    const vizinho = oferecidos[(oferecidos.indexOf(k) + passoDaSeta + n) % n];
    trocarTipo(vizinho);
    grupoDoTipoRef.current?.querySelector<HTMLElement>(`[data-testid="import-tipo-${vizinho}"]`)?.focus();
  };

  const confirmar = async () => {
    // Negócios sem título: o título de cada um sai do nome do contato.
    const final = kind === "deals" ? comTituloDoContato(headers, rows, efetivo) : { headers, rows, mapping: efetivo };
    const pronto: PlanoDaPlanilha = {
      tipo: "planilha", kind, source, fileName, headers: final.headers, rows: final.rows, lineNumbers, mapping: final.mapping,
      // Com o funil vindo da planilha, as etapas nascem com os mesmos nomes: não há de/para.
      stages: funil ? {} : mapaEtapas,
      funil,
    };
    setErro(null);
    setEnviando(true);
    // O estado de antes: o resultado só vale quando o motor trouxer um estado novo.
    const noInicio = estado;
    try {
      await onConfirmar(pronto);
      if (onboarding) setEntregue(true);
      else plano.acompanhar(chaveDaOrigem({ tipo: "planilha", arquivo: fileName }), noInicio);
    } catch (e) {
      setErro(textoDoErroAoComecar(e));
    } finally {
      setEnviando(false);
    }
  };

  const recomecar = () => {
    setPasso(1);
    setHeaders([]);
    setRows([]);
    setDestinos({});
    setMarcadas(new Set());
    setTrocando(null);
    setEscolhasDeEtapa({});
    plano.esquecer();
    setErro(null);
  };

  const textoDaColuna = (i: number): string => {
    const destino = destinos[i] ?? IGNORAR;
    if (destino === IGNORAR) return TEXTO_NAO_RECONHECIDA;
    if (destino.startsWith(CUSTOM_PREFIX)) return marcadas.has(i) ? textoDoDestino(null, rotulos[i]) : TEXTO_NAO_RECONHECIDA;
    return textoDoDestino(campos.find((c) => c.key === destino)?.label ?? destino, rotulos[i]);
  };

  // Este plano: entregue e ainda sem fim. O motor ocupado com outro só desliga o botão.
  const ocupado = enviando || plano.esperando || entregue;
  const esperaOutro = estado?.fase === "rodando" && !ocupado ? estado : null;
  const passos = onboarding ? ["Arquivo", "Colunas"] : ["Arquivo", "Colunas", "Resultado"];
  const passoVisivel = resultado ? 3 : passo;
  const totais = resultado ? totaisDoResumo(resultado) : null;
  const feitas = estado?.fase === "rodando" ? estado.feitas : 0;
  const totalDoMotor = estado?.fase === "rodando" ? estado.total ?? rows.length : rows.length;
  const desligado = ocupado || motorOcupado || falta !== null;

  const idTitulo = `${idBase}-titulo`;
  const conteudo = (
    <div className={s.pilha}>
      {!onboarding && (
        <CartaoTopo nivel={2} id={idTitulo} titulo="Importar uma planilha" apoio="Contatos, empresas, negócios ou atividades, de um arquivo CSV." />
      )}
      <ol className={s.passos}>
        {passos.map((r, i) => (
          <li key={r} data-atual={passoVisivel === i + 1 ? "" : undefined} aria-current={passoVisivel === i + 1 ? "step" : undefined}>{i + 1}. {r}</li>
        ))}
      </ol>

      {passoVisivel === 1 && (
        <div className={s.pilha}>
          {onboarding ? (
            // No onboarding entra um arquivo só: a ordem entre tipos e a deduplicação não cabem aqui.
            <div className="grid gap-1">
              <p className={s.nota}>{TEXTO_AJUDA_PLANILHA_ONBOARDING}</p>
              {oferecidos.includes("deals") && <p className={s.nota}>{TEXTO_FUNIL_COM_NEGOCIOS}</p>}
            </div>
          ) : (
            <p className={s.nota}>{TEXTO_AJUDA_PLANILHA_CONFIGURACOES}</p>
          )}
          <ModeloDaPlanilha tipos={oferecidos} />
          <label className={s.arquivo}>
            <Upload size={24} strokeWidth={1.5} aria-hidden="true" />
            <span>Escolher arquivo CSV</span>
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => lerArquivo(e.target.files?.[0])} data-testid="import-file" />
          </label>
          {onboarding && onVoltar && (
            <div className="flex">
              <Botao variante="discreto" onClick={onVoltar} data-testid="dados-voltar">Voltar</Botao>
            </div>
          )}
        </div>
      )}

      {passoVisivel === 2 && (
        <div className={s.pilha}>
          <p className={s.texto}>
            {fileName}: {rows.length} linha{rows.length === 1 ? "" : "s"}.{" "}
            <span data-testid="import-tipo-texto">{textoDoTipo(IMPORT_KIND_LABELS[kind])}</span>
          </p>
          <div className={s.tipos}>
            <span className={s.nota}>{TEXTO_TROCAR_TIPO}</span>
            <div ref={grupoDoTipoRef} role="radiogroup" aria-label="Tipo da planilha" className={s.grupo}>
              {oferecidos.map((k) => (
                <Botao
                  key={k}
                  role="radio"
                  aria-checked={k === kind}
                  // Só o tipo escolhido entra no Tab; os outros, pelas setas.
                  tabIndex={k === kind ? 0 : -1}
                  // O tamanho dos controles da plataforma: 40 px no computador, 44 no celular.
                  tamanho="padrao"
                  variante={k === kind ? "principal" : "contorno"}
                  onClick={() => trocarTipo(k)}
                  onKeyDown={(e) => setaNoTipo(e, k)}
                  disabled={ocupado}
                  data-testid={`import-tipo-${k}`}
                >
                  {IMPORT_KIND_LABELS[k]}
                </Botao>
              ))}
            </div>
          </div>

          <p className={s.subtitulo}>{TEXTO_MARQUE_AS_COLUNAS}</p>
          <ul ref={listaRef} className={s.colunas}>
            {headers.map((_, i) => {
              const h = rotulos[i];
              const amostra = amostraDaColuna(rows, i);
              // Atividades não têm campo extra: a coluna sem campo não tem o que trazer.
              const semDestino = kind === "activities" && (destinos[i] ?? IGNORAR) === IGNORAR;
              const idDestino = `${idBase}-destino-${i}`;
              const idExemplo = `${idBase}-exemplo-${i}`;
              // No Tab, a caixa diz para onde a coluna vai (e o exemplo).
              const descricao = [trocando === i ? null : idDestino, amostra ? idExemplo : null].filter(Boolean).join(" ") || undefined;
              return (
                <li
                  key={i}
                  // Grade, e não linha solta: em toda coluna o destino e o "trocar" ficam no
                  // mesmo lugar, com texto curto ou longo. No celular são três linhas (o nome;
                  // o exemplo; o destino e o "trocar"). Em tela maior, o nome com o exemplo
                  // embaixo, o destino ao lado e o "trocar" no fim.
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,17rem)_auto]"
                  data-testid={`import-map-${i}`}
                >
                  <label
                    className="col-span-2 flex min-h-10 min-w-0 cursor-pointer items-center gap-2 sm:col-span-1 sm:col-start-1 sm:row-start-1"
                    title={semDestino ? TEXTO_SEM_CAMPO_EXTRA : h}
                  >
                    <Checkbox
                      checked={marcadas.has(i)}
                      onCheckedChange={(v) => marcar(i, v === true)}
                      disabled={semDestino || ocupado}
                      title={semDestino ? TEXTO_SEM_CAMPO_EXTRA : undefined}
                      aria-label={h}
                      aria-describedby={descricao}
                      data-testid={`import-col-${i}`}
                    />
                    <span className={s.nomeDaColuna}>{h}</span>
                  </label>
                  {amostra && (
                    <span
                      id={idExemplo}
                      className={`${s.exemplo} col-span-2 min-w-0 pl-6 sm:col-span-1 sm:col-start-1 sm:row-start-2 sm:pb-2`}
                      title={amostra}
                    >
                      ex.: {amostra}
                    </span>
                  )}
                  {trocando === i ? (
                    <div className="col-span-2 py-1 pl-6 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:w-72 sm:self-center sm:justify-self-end sm:pl-0">
                      {/* Escolha dentro da linha, sem rótulo à vista: o nome vem do aria-label. */}
                      <Select
                        defaultOpen
                        // Desmarcada, abre sem valor: o Radix não avisa a escolha do valor que
                        // já está, e escolher o destino que a coluna tem precisa marcá-la.
                        value={marcadas.has(i) ? destinos[i] ?? IGNORAR : ""}
                        onValueChange={(v) => escolherDestino(i, v)}
                        onOpenChange={(aberto) => { if (!aberto) fecharTrocar(i); }}
                      >
                        <SelectTrigger className={classesCampo.gatilho} aria-label={`Destino da coluna ${h}`} data-testid={`import-destino-${i}`}><SelectValue placeholder={CONVITE_DO_TROCAR} /></SelectTrigger>
                        <SelectContent>
                          {campos.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
                          {extras[i] && <SelectItem value={extras[i]}>Campo extra "{h}"</SelectItem>}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    <>
                      <span
                        id={idDestino}
                        // Cabeçalho longo sem espaço (pergunta de formulário) quebra em qualquer ponto.
                        className={`${s.destino} min-w-0 pl-6 [overflow-wrap:anywhere] sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:self-center sm:pl-0`}
                        data-marcada={marcadas.has(i) ? "" : undefined}
                      >
                        {textoDaColuna(i)}
                      </span>
                      <button
                        type="button"
                        className={`${s.trocar} justify-self-end sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:self-center`}
                        onClick={() => setTrocando(i)}
                        disabled={ocupado}
                        aria-label={`Trocar o destino da coluna ${h}`}
                        data-testid={`import-trocar-${i}`}
                      >
                        trocar
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>

          {funil && <PreviaDoFunil etapas={funil} />}
          {etapasDemais && <p className={s.texto}>{TEXTO_ETAPAS_DEMAIS}</p>}
          {!funil && kind === "deals" && etapasOrigem.length > 0 && (
            <fieldset className={s.depara}>
              <legend className={s.legenda}>{TEXTO_DEPARA_PLANILHA}</legend>
              {etapasOrigem.map((nome, n) => {
                const id = `${idBase}-etapa-${n}`;
                return (
                  <CampoDeEscolha key={nome} id={id} rotulo={nome}>
                    <Select value={mapaEtapas[nome] || NAO_MAPEAR} onValueChange={(v) => setEscolhasDeEtapa({ ...escolhasDeEtapa, [nome]: v === NAO_MAPEAR ? "" : v })}>
                      <SelectTrigger id={id} className={classesCampo.gatilho} data-testid={`import-stage-${nome}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NAO_MAPEAR}>Primeira etapa do funil</SelectItem>
                        {(stages ?? []).map((st) => <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </CampoDeEscolha>
                );
              })}
            </fieldset>
          )}
          {tituloDoContato && (
            <p className={s.texto} data-testid="import-titulo-do-contato">{TEXTO_TITULO_DO_CONTATO}</p>
          )}
          {/* Região viva sempre montada, com o texto só quando falta: assim o leitor de tela anuncia a frase. */}
          <p className={falta ? s.falta : "sr-only"} role="status" data-testid="import-falta">{falta}</p>
          {avisoDemo && <AvisoDemo />}
          {plano.rodandoEste && (
            <p className={s.texto} data-testid="import-progress">Importando {feitas} de {totalDoMotor}…</p>
          )}
          {/* O mesmo trinco do botão final: sem coluna que identifica, não tenta de novo. */}
          {erro && <ErroAoComecar texto={erro} onTentar={confirmar} ocupado={desligado} />}
          <div className={s.acoes}>
            <Botao variante="discreto" onClick={recomecar} disabled={ocupado}>Voltar</Botao>
            <div className={s.fim}>
              {esperaOutro && <EsperaDoMotor estado={esperaOutro} />}
              {onboarding ? (
                <Botao onClick={confirmar} disabled={desligado} data-testid="importar-e-seguir">{enviando ? "Começando…" : "Importar e seguir"}</Botao>
              ) : (
                <Botao onClick={confirmar} disabled={desligado} data-testid="import-run" data-via-event="importar_planilha">
                  {ocupado ? "Importando…" : `Importar ${rows.length} linha${rows.length === 1 ? "" : "s"}`}
                </Botao>
              )}
            </div>
          </div>
        </div>
      )}

      {passoVisivel === 3 && resultado && totais && (
        <div className={s.pilha} data-testid="import-result">
          <p className={s.texto}>
            {plural(totais.criados, "criado")}, {plural(totais.atualizados, "atualizado")}, {totais.erros} com erro.
            {/* A frase de cima fica intacta (o e2e confere); os que já estavam vêm depois. */}
            {totais.pulados > 0 && ` ${totais.pulados} já estava${totais.pulados === 1 ? "" : "m"} aqui.`}
          </p>
          {resultado.errosPorLinha.length > 0 && (
            <ul className={s.errosDaLinha}>
              {resultado.errosPorLinha.slice(0, 20).map((e) => <li key={e.row_number}>Linha {e.row_number}: {e.error}</li>)}
            </ul>
          )}
          <div className="flex">
            <Botao variante="contorno" onClick={recomecar}>Importar outro arquivo</Botao>
          </div>
        </div>
      )}
    </div>
  );

  // Nos Primeiros passos o importador já está dentro do cartão da tela: sem outro cartão.
  if (onboarding) return conteudo;
  return (
    <Cartao ariaLabelledby={idTitulo} data-testid="import-planilha">
      {conteudo}
    </Cartao>
  );
}
