import { useEffect, useRef, useState } from "react";
import { FileText, Globe, Loader2, Type, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Painel } from "@/components/setup/telas/Painel";
import type { DocumentoStudio } from "@/hooks/useStudioIntegracao";
import { milCaracteres } from "./estado";

const MAX_ARQUIVO_BYTES = 2 * 1024 * 1024;
const EXTENSOES = ".md,.markdown,.txt,.json,.yaml,.yml,.html,.htm";

/** Quanto tempo já passou, para a espera do agente não parecer travada. */
function Cronometro({ ativo }: { ativo: boolean }) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!ativo) { setS(0); return; }
    const id = setInterval(() => setS((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, [ativo]);
  if (!ativo) return null;
  return <span className="tabular-nums">{s}s</span>;
}

/**
 * Segunda etapa: a documentação da API — por URL (a function baixa), por
 * arquivo (lido aqui no navegador) ou colada. Tudo vira texto para o agente.
 */
export function EtapaDocumentacao({
  ferramenta, documentos, lendo, gerando, onMudar, onVoltar, onGerar,
}: {
  ferramenta: string;
  documentos: DocumentoStudio[];
  lendo: boolean;
  gerando: boolean;
  onMudar: (documentos: DocumentoStudio[]) => void;
  onVoltar: () => void;
  /** URLs ainda não lidas vão junto: a página baixa antes de gerar. */
  onGerar: (urls: string[]) => void;
}) {
  const [url, setUrl] = useState("");
  const [urls, setUrls] = useState<string[]>([]);
  const [texto, setTexto] = useState("");
  const arquivo = useRef<HTMLInputElement>(null);
  const ocupado = lendo || gerando;

  const adicionarUrl = () => {
    const u = url.trim();
    if (!u) return;
    if (!/^https:\/\/\S+$/i.test(u)) { toast.error("A URL precisa começar com https://"); return; }
    if (urls.includes(u) || documentos.some((d) => d.nome === u)) { setUrl(""); return; }
    if (urls.length >= 8) { toast.error("No máximo 8 páginas por vez."); return; }
    setUrls([...urls, u]);
    setUrl("");
  };

  const adicionarTexto = () => {
    const t = texto.trim();
    if (t.length < 50) { toast.error("Cole um trecho maior da documentação (pelo menos algumas linhas)."); return; }
    onMudar([...documentos, { nome: `Texto colado ${documentos.filter((d) => d.origem === "texto").length + 1}`, texto: t, origem: "texto" }]);
    setTexto("");
  };

  const lerArquivos = async (lista: FileList | null) => {
    if (!lista) return;
    const novos: DocumentoStudio[] = [];
    for (const f of Array.from(lista)) {
      if (f.size > MAX_ARQUIVO_BYTES) { toast.error(`${f.name}: maior que 2 MB.`); continue; }
      const conteudo = await f.text();
      if (!conteudo.trim()) { toast.error(`${f.name}: arquivo vazio.`); continue; }
      novos.push({ nome: f.name, texto: conteudo, origem: "arquivo" });
    }
    if (novos.length) onMudar([...documentos, ...novos]);
    if (arquivo.current) arquivo.current.value = "";
  };

  const temAlgo = documentos.length > 0 || urls.length > 0;

  return (
    <Painel testid="studio-documentacao">
      <div className="via-painel-capa space-y-1">
        <h2 className="text-[21px] font-medium tracking-[-0.015em]">Onde está a documentação da API {ferramenta ? `da ${ferramenta}` : ""}?</h2>
        <p className="text-sm">Pode ser o link da documentação, um arquivo (.md, .txt, .json, .yaml, .html) ou o texto colado. Quanto mais completa, melhor a receita.</p>
      </div>
      <div className="space-y-5 p-5 sm:p-6">
        <div className="space-y-1.5">
          <Label htmlFor="studio-url">Link da documentação</Label>
          <div className="flex gap-2">
            <Input
              id="studio-url"
              value={url}
              placeholder="https://docs.ferramenta.com.br/api"
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); adicionarUrl(); } }}
              disabled={ocupado}
              data-testid="studio-url"
            />
            <Button type="button" variant="outline" onClick={adicionarUrl} disabled={ocupado || !url.trim()} data-testid="studio-url-adicionar">Adicionar</Button>
          </div>
          <p className="text-xs text-[var(--via-text-muted)]">Documentação que só aparece depois de carregar scripts pode vir vazia — nesse caso, cole o texto.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="studio-arquivo">Arquivo</Label>
            <input
              ref={arquivo}
              id="studio-arquivo"
              type="file"
              accept={EXTENSOES}
              multiple
              onChange={(e) => void lerArquivos(e.target.files)}
              disabled={ocupado}
              className="block w-full text-sm text-[var(--via-text-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-[rgba(10,31,59,0.06)] file:px-4 file:py-2 file:text-sm file:font-medium file:text-[var(--via-text-primary)]"
              data-testid="studio-arquivo"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="studio-texto">Ou cole o texto</Label>
            <Textarea id="studio-texto" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} disabled={ocupado} placeholder="Endpoints, autenticação, exemplos de requisição e resposta…" data-testid="studio-texto" />
            <Button type="button" variant="outline" size="sm" onClick={adicionarTexto} disabled={ocupado || texto.trim().length < 50} data-testid="studio-texto-adicionar">Adicionar texto</Button>
          </div>
        </div>

        {temAlgo && (
          <ul className="space-y-1" aria-label="Documentação reunida" data-testid="studio-documentos">
            {urls.map((u) => (
              <li key={u} className="flex items-center gap-3 rounded-2xl bg-[rgba(10,31,59,0.04)] px-3.5 py-2.5 text-sm">
                <Globe className="h-4 w-4 shrink-0 text-[var(--via-text-muted)]" strokeWidth={1.5} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[var(--via-text-primary)]">{u}</span>
                <span className="text-xs text-[var(--via-text-muted)]">{lendo ? "lendo…" : "vai ser lida"}</span>
                <button type="button" onClick={() => setUrls(urls.filter((x) => x !== u))} disabled={ocupado} className="text-[var(--via-text-muted)] hover:text-[var(--via-text-primary)]" aria-label={`Remover ${u}`}>
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </li>
            ))}
            {documentos.map((d, i) => (
              <li key={`${d.nome}-${i}`} className="flex items-center gap-3 rounded-2xl bg-[rgba(10,31,59,0.04)] px-3.5 py-2.5 text-sm">
                {d.origem === "url" ? <Globe className="h-4 w-4 shrink-0 text-[var(--via-text-muted)]" strokeWidth={1.5} aria-hidden />
                  : d.origem === "arquivo" ? <FileText className="h-4 w-4 shrink-0 text-[var(--via-text-muted)]" strokeWidth={1.5} aria-hidden />
                  : <Type className="h-4 w-4 shrink-0 text-[var(--via-text-muted)]" strokeWidth={1.5} aria-hidden />}
                <span className="min-w-0 flex-1 truncate text-[var(--via-text-primary)]">{d.nome}</span>
                <span className="text-xs text-[var(--via-text-muted)]">{milCaracteres(d.texto.length)}</span>
                <button type="button" onClick={() => onMudar(documentos.filter((_, j) => j !== i))} disabled={ocupado} className="text-[var(--via-text-muted)] hover:text-[var(--via-text-primary)]" aria-label={`Remover ${d.nome}`}>
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </li>
            ))}
          </ul>
        )}

        {ocupado && (
          <p className="flex items-center gap-2 text-sm text-[var(--via-text-body)]" role="status" data-testid="studio-progresso">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden />
            {lendo ? "Lendo a documentação…" : "Escrevendo a receita e revisando contra a documentação. Leva de 20 segundos a 1 minuto…"}
            <Cronometro ativo={ocupado} />
          </p>
        )}

        <div className="flex items-center justify-between">
          <Button variant="outline" onClick={onVoltar} disabled={ocupado}>Voltar</Button>
          <Button onClick={() => onGerar(urls)} disabled={ocupado || !temAlgo} data-testid="studio-gerar">
            {ocupado ? "Trabalhando…" : "Escrever a receita"}
          </Button>
        </div>
      </div>
    </Painel>
  );
}
