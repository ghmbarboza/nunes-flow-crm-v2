import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Ban, Copy, KeyRound, Plus } from "lucide-react";
import {
  Aviso, Botao, Cartao, CartaoTopo, Estado, EstadoVazio, Tabela, type Classes, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { quandoComHora } from "@/lib/format";
import { diaDeBrasilia } from "@/lib/painel";
import {
  apiBaseUrl, useApiKeys, useApiRequestLogs, useRevokeApiKey, type ApiKey, type ApiRequestLog,
} from "@/hooks/useApiKeys";
import { Confirmar } from "./Confirmar";
import { NovaChave } from "./api/NovaChave";
import { copiarTexto } from "./api/copiar";
import { nomesDosEscopos } from "./api/escopos";
import estilos from "./api/Api.module.css";

const s = estilos as Classes<
  | "secoes" | "secaoDeLista" | "texto" | "mono" | "linhaDoEndereco" | "endereco" | "exemplo" | "exemploTopo"
  | "exemploTitulo" | "codigo" | "rodape" | "permissoes" | "detalheLinha" | "detalhePermissoes" | "chamada"
  | "erroDaChamada"
>;

const CHAVE_DE_EXEMPLO = "fcrm_live_SUA_CHAVE";
const CLASSE_DO_LINK = "break-all underline underline-offset-2 hover:decoration-2";

/** Os exemplos de "Como usar", com o endereço base desta conta. */
function exemplosDaApi(base: string) {
  return [
    {
      id: "funis",
      titulo: "Listar os funis",
      codigo: `curl ${base}/pipelines \\\n  -H "Authorization: Bearer ${CHAVE_DE_EXEMPLO}"`,
    },
    {
      id: "negocio",
      titulo: "Criar um negócio",
      codigo: `curl -X POST ${base}/deals \\\n  -H "Authorization: Bearer ${CHAVE_DE_EXEMPLO}" -H "Content-Type: application/json" \\\n  -d '{"email":"lead@empresa.com","title":"Proposta","value":4900,"stage":"Proposta"}'`,
    },
  ];
}

/** O último uso da chave em frase, para o celular, onde não há o título da coluna. */
function usoDaChave(k: ApiKey, hoje: string): string {
  if (!k.last_used_at) return "Nunca usada";
  const quando = quandoComHora(k.last_used_at, hoje);
  if (!quando) return "";
  return diaDeBrasilia(k.last_used_at) === hoje ? `Usada hoje às ${quando}` : `Usada em ${quando}`;
}

/**
 * Configurações > API: chaves com escopos para outras ferramentas e soluções
 * operarem o CRM, como chamar (com os exemplos) e as últimas chamadas.
 */
export default function ApiSettings() {
  const base = apiBaseUrl();
  return (
    <div className={s.secoes} data-testid="api-settings">
      <Chaves />
      <ComoUsar base={base} />
      <UltimasChamadas />
    </div>
  );
}

function Chaves() {
  const { data: chaves, isLoading, error, refetch } = useApiKeys();
  const revogar = useRevokeApiKey();
  const [aberto, setAberto] = useState(false);
  // A chave da pergunta fica guardada enquanto a janela fecha: o título não pisca vazio.
  const [revogando, setRevogando] = useState<ApiKey | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const hoje = diaDeBrasilia(new Date());

  // "Nova chave" (ou "Criar a primeira chave", quando não sobra nenhuma). Depois de
  // revogar, o foco vai para ele: o "..." que abriu a pergunta saiu da lista com a linha.
  const refDaNova = useRef<HTMLButtonElement>(null);
  const [focarNova, setFocarNova] = useState(false);
  useEffect(() => {
    if (!focarNova || confirmando) return;
    setFocarNova(false);
    refDaNova.current?.focus();
  }, [focarNova, confirmando]);

  const ativas = (chaves ?? []).filter((k) => !k.revoked_at);
  const revogadas = (chaves ?? []).filter((k) => k.revoked_at);

  // Sem aviso de sucesso: a linha sai da lista na hora. O erro avisa e relança, para a
  // confirmação ficar aberta.
  const revogarChave = async () => {
    if (!revogando) return;
    try {
      await revogar.mutateAsync(revogando.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível revogar a chave.");
      throw e;
    }
    setFocarNova(true);
  };

  const colunas: ColunaDaTabela<ApiKey>[] = [
    {
      id: "nome",
      titulo: "Nome",
      principal: true,
      celula: (k) => (
        <span>
          <span className="font-medium">{k.name}</span>{" "}
          <span className={s.mono} style={{ color: "var(--via-tinta-2)" }}>{k.key_prefix}…</span>
        </span>
      ),
    },
    {
      id: "pode",
      titulo: "Pode fazer",
      celula: (k) => <span className={s.permissoes}>{nomesDosEscopos(k.scopes)}</span>,
    },
    { id: "limite", titulo: "Limite", numero: true, celula: (k) => `${k.rate_limit_per_minute} por minuto` },
    {
      id: "uso",
      titulo: "Último uso",
      celula: (k) => (k.last_used_at ? quandoComHora(k.last_used_at, hoje) : "Nunca"),
    },
  ];

  const botaoNova = (rotulo: string) => (
    <Botao
      ref={refDaNova}
      tamanho="compacto"
      icone={<Plus size={18} strokeWidth={1.75} />}
      onClick={() => setAberto(true)}
      data-testid="api-key-new"
    >
      {rotulo}
    </Botao>
  );

  const vazio = (
    <EstadoVazio
      compacto
      nivelTitulo={3}
      icone={<KeyRound size={20} strokeWidth={1.5} />}
      oQueFalta="Nenhuma chave ativa"
      porQueImporta="Crie uma chave para conectar uma solução do Viver de IA, o n8n, o Make ou o seu sistema."
      acao={botaoNova("Criar a primeira chave")}
    />
  );

  // Seção sem caixa, como as listas do Funil: no celular a Tabela já vira um cartão.
  return (
    <section className={s.secaoDeLista} aria-labelledby="api-chaves-titulo" data-testid="api-chaves">
      <CartaoTopo
        id="api-chaves-titulo"
        nivel={2}
        titulo="Chaves de acesso"
        apoio="Cada ferramenta recebe a própria chave, só com o que precisa fazer. A chave aparece uma vez, na criação."
        // Com a lista vazia, a ação é o "Criar a primeira chave" do vazio: um botão principal só.
        acao={!isLoading && !error && ativas.length > 0 ? botaoNova("Nova chave") : undefined}
      />
      {error ? (
        <Aviso
          tom="erro"
          titulo="Não foi possível carregar as chaves."
          acao={
            <Botao variante="contorno" tamanho="compacto" onClick={() => void refetch()}>
              Tentar de novo
            </Botao>
          }
        >
          {error instanceof Error ? error.message : undefined}
        </Aviso>
      ) : (
        <Tabela<ApiKey>
          rotulo="Chaves de acesso"
          linhas={ativas}
          chave={(k) => k.id}
          colunas={colunas}
          carregando={isLoading}
          vazio={vazio}
          acoes={(k) => (
            <MenuDaLinha rotulo={`Ações da chave ${k.name}`} testId="api-key-acoes">
              <DropdownMenuItem
                onSelect={() => {
                  setRevogando(k);
                  setConfirmando(true);
                }}
                data-testid="api-key-revogar"
              >
                <Ban className="mr-2 h-4 w-4" strokeWidth={1.5} />
                Revogar
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{
            titulo: (k) => k.name,
            // O que as colunas mostram no computador: o começo da chave, o último uso e as permissões.
            detalhe: (k) => {
              const uso = usoDaChave(k, hoje);
              return (
                <>
                  <span className={s.detalheLinha}>
                    <span className={s.mono}>{k.key_prefix}…</span>
                    {uso ? ` · ${uso}` : null}
                  </span>
                  <span className={s.detalhePermissoes}>{nomesDosEscopos(k.scopes)}</span>
                </>
              );
            },
          }}
          atributosDaLinha={(k) => ({ "data-testid": `api-key-${k.key_prefix}` })}
        />
      )}
      {revogadas.length > 0 && (
        <p className={s.rodape} data-testid="api-key-revogadas">
          {revogadas.length} chave{revogadas.length > 1 ? "s" : ""} revogada{revogadas.length > 1 ? "s" : ""}.
        </p>
      )}

      <NovaChave open={aberto} onOpenChange={setAberto} />
      <Confirmar
        aberto={confirmando}
        titulo={`Revogar a chave "${revogando?.name ?? ""}"?`}
        descricao="A ferramenta que usa esta chave para de acessar o CRM na hora. Não dá para desfazer: para voltar, crie uma chave nova."
        acao="Revogar chave"
        aoConfirmar={revogarChave}
        aoFechar={() => setConfirmando(false)}
        testId="api-key-revogar-confirmar"
      />
    </section>
  );
}

function ComoUsar({ base }: { base: string }) {
  return (
    <Cartao ariaLabelledby="api-uso-titulo" data-testid="api-como-usar">
      <CartaoTopo
        id="api-uso-titulo"
        titulo="Como usar"
        apoio="Toda chamada leva a chave no cabeçalho Authorization."
      />
      <div className={s.linhaDoEndereco}>
        <span className={s.texto}>Endereço base</span>
        <code className={s.endereco} data-testid="api-base">{base}</code>
        <Botao
          variante="contorno"
          tamanho="compacto"
          icone={<Copy size={16} strokeWidth={1.5} />}
          onClick={() => void copiarTexto(base, "Endereço copiado.")}
          aria-label="Copiar endereço base"
          data-testid="api-copiar-base"
        >
          Copiar
        </Botao>
      </div>
      {exemplosDaApi(base).map((e) => (
        <div key={e.id} className={s.exemplo}>
          <div className={s.exemploTopo}>
            <h3 className={s.exemploTitulo}>{e.titulo}</h3>
            <Botao
              variante="discreto"
              tamanho="compacto"
              icone={<Copy size={16} strokeWidth={1.5} />}
              onClick={() => void copiarTexto(e.codigo, "Exemplo copiado.")}
              aria-label={`Copiar o exemplo ${e.titulo}`}
              data-testid={`api-copiar-exemplo-${e.id}`}
            >
              Copiar
            </Botao>
          </div>
          <pre className={s.codigo} data-testid={`api-exemplo-${e.id}`}>{e.codigo}</pre>
        </div>
      ))}
      <p className={s.texto}>
        Documentação completa (OpenAPI):{" "}
        {/* Sempre sublinhado (o `a:hover` global não muda nada): o hover engrossa a linha. */}
        <a
          className={CLASSE_DO_LINK}
          style={{ color: "var(--via-tinta)" }}
          href={`${base}/openapi.json`}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="api-openapi"
        >
          {base}/openapi.json
        </a>
        . Os avisos que o CRM manda para outros sistemas (webhooks) ficam em{" "}
        <Link className={CLASSE_DO_LINK} style={{ color: "var(--via-tinta)" }} to="/settings/integrations?integration=webhooks" data-testid="api-link-webhooks">
          Integrações
        </Link>
        .
      </p>
    </Cartao>
  );
}

/** O código da resposta, com a cor só reforçando o texto. */
function Resultado({ status }: { status: number }) {
  return <Estado tom={status >= 400 ? "erro" : "sucesso"} rotulo={String(status)} />;
}

function UltimasChamadas() {
  const { data: logs, isLoading, error } = useApiRequestLogs(50);
  const hoje = diaDeBrasilia(new Date());

  const colunas: ColunaDaTabela<ApiRequestLog>[] = [
    { id: "quando", titulo: "Quando", celula: (l) => quandoComHora(l.created_at, hoje) },
    { id: "resultado", titulo: "Resultado", celula: (l) => <Resultado status={l.status} /> },
    {
      id: "chamada",
      titulo: "Chamada",
      principal: true,
      celula: (l) => (
        <span className={s.chamada}>
          <span className={s.mono}>{l.method} {l.path}</span>
          {/* Só abaixo de 1440 px, quando a coluna Erro sai: o erro não some da tela. */}
          {l.error ? <span className={s.erroDaChamada} title={l.error}>{l.error}</span> : null}
        </span>
      ),
    },
    { id: "tempo", titulo: "Tempo", numero: true, celula: (l) => (l.duration_ms !== null ? `${l.duration_ms} ms` : "") },
    {
      id: "erro",
      titulo: "Erro",
      // A 1280 a tabela rolava de lado com ela.
      esconderAbaixoDe: 1440,
      celula: (l) => (l.error ? <span className="block max-w-xs truncate" title={l.error}>{l.error}</span> : null),
    },
  ];

  return (
    <section className={s.secaoDeLista} aria-labelledby="api-chamadas-titulo" data-testid="api-logs">
      <CartaoTopo
        id="api-chamadas-titulo"
        nivel={2}
        titulo="Últimas chamadas"
        apoio="As 50 mais recentes, de todas as chaves."
      />
      {error ? (
        <Aviso tom="erro" compacto>
          Não foi possível carregar as últimas chamadas.
        </Aviso>
      ) : (
        <Tabela<ApiRequestLog>
          rotulo="Últimas chamadas"
          linhas={logs ?? []}
          chave={(l) => l.id}
          colunas={colunas}
          carregando={isLoading}
          vazio={<p className={s.texto}>Nenhuma chamada ainda.</p>}
          celular={{
            titulo: (l) => <span className={s.mono}>{l.method} {l.path}</span>,
            detalhe: (l) => [quandoComHora(l.created_at, hoje), l.error].filter(Boolean).join(" · "),
            lado: (l) => <Resultado status={l.status} />,
          }}
          atributosDaLinha={() => ({ "data-testid": "api-log" })}
        />
      )}
    </section>
  );
}
