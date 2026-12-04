import { useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Marca } from "@/components/Marca";
import { Botao, type Classes } from "@/components/via";
import { ConversaConexao } from "@/components/conexao/ConversaConexao";
import { criarServicosReais, type ServicosConexao } from "@/components/conexao/servicos";
import type { RetornoDaAutorizacao } from "@/components/conexao/useJornadaConexao";
import estilos from "@/components/conexao/Conexao.module.css";
import { useAuth } from "@/hooks/useAuth";
import { useOrgId } from "@/hooks/useOrgId";
import { useOrganization } from "@/hooks/useSetup";
import { useContatoDaAjuda } from "@/lib/ajuda";
import { relerFerramentas, useSistemasDaEmpresa } from "@/lib/ferramentaExterna";
import { conexaoVeioDosPrimeirosPassos, voltarAosPrimeirosPassos } from "@/lib/voltaDaConexao";

const s = estilos as Classes<"pagina" | "topo" | "palco" | "botao">;

/** "Almir Souza" → "Almir". */
function primeiroNome(nome: string | null | undefined): string | null {
  const p = nome?.trim().split(/\s+/)[0];
  return p ? p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1) : null;
}

/**
 * /integracoes/conectar: a conversa em que a assistente conduz o dono a
 * conectar o sistema da empresa (Bling, Omie, Tiny ou outro). Tela cheia, sem
 * a casca do app, como o onboarding; só admin. `?ferramenta_id=` abre a conexão
 * daquela linha; sem ele, a conversa acha a da org (ou cria no passo 1) e põe o
 * id no endereço, para recarregar cair no mesmo lugar. A volta da tela do
 * sistema (Bling) traz `&oauth_state=<state>&oauth_code=<code>` ou
 * `&erro=<motivo>`: a conversa chama `conexao-oauth finalizar` assim que abre
 * (o código vale 30 segundos) e tira os três do endereço. Ao sair (pelo fim, por
 * "Continuar depois" ou para Contatos), a lista de Integrações e o convite do
 * canto releem as conexões: o que mudou aqui aparece lá.
 *
 * Aberta pelo cartão "Outros" dos Primeiros passos (a marca de ida, lida só ao
 * montar: o login do Bling sai da página e volta), a saída vai para /setup em
 * vez do painel. O botão do topo continua "Continuar depois": é o nome que as
 * falas da conversa usam. Pelo fim ou por "Continuar depois", a volta diz se a
 * conexão começou: há `ferramenta_id` no endereço agora, ou a empresa tem um
 * sistema `conectando`. Uma linha `conectada` não conta: a conversa só mexe
 * numa linha conectada pelo passo 1, que põe o id no endereço; sem ele, é um
 * sistema ligado antes, e quem só abriu "Outros" e voltou tem que poder
 * escolher de novo. Com a conexão começada, a etapa "Seus dados" fecha
 * sozinha. O ramo da planilha volta sem ela, para a pessoa escolher a planilha
 * lá.
 *
 * `servicos` só existe para os testes trocarem o servidor por um falso.
 */
export default function ConectarSistemaPage({ servicos: deFora, atraso }: { servicos?: ServicosConexao; atraso?: number } = {}) {
  const { isAdmin, profile } = useAuth();
  const orgId = useOrgId();
  const org = useOrganization();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const servicos = useMemo(() => deFora ?? criarServicosReais(), [deFora]);
  const { linhas } = useSistemasDaEmpresa();
  // O "Falar com o suporte" usa o contato da org (Configurações > Geral) ou o padrão.
  const contato = useContatoDaAjuda();
  // A conversa guarda as saídas e pode chamá-las depois de o endereço mudar: o
  // endereço e as linhas de agora, lidos na hora de sair.
  const agoraRef = useRef({ params, linhas });
  agoraRef.current = { params, linhas };

  // Lidos uma vez: a conversa guarda o resto na linha.
  const [ferramentaId] = useState(() => params.get("ferramenta_id"));
  const [veioDoSetup] = useState(() => conexaoVeioDosPrimeirosPassos(orgId));
  const [retorno] = useState<RetornoDaAutorizacao | null>(() => {
    const state = params.get("oauth_state");
    const code = params.get("oauth_code");
    const erro = params.get("erro");
    return state || erro ? { state, code, erro: state && code ? null : erro } : null;
  });

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  const irPara = (rota: string) => {
    void relerFerramentas(orgId);
    navigate(rota, { replace: true });
  };
  const sair = () => {
    if (!veioDoSetup) return irPara("/dashboard");
    const { params: agora, linhas: sistemas } = agoraRef.current;
    const comecada = !!agora.get("ferramenta_id") || sistemas.some((l) => l.status === "conectando");
    voltarAosPrimeirosPassos(orgId, comecada);
    irPara("/setup");
  };
  // O ramo da planilha: de volta à escolha de "Seus dados", sem fechar a etapa.
  const irParaOutraTela = (rota: string) => {
    if (!veioDoSetup) return irPara(rota);
    voltarAosPrimeirosPassos(orgId, false);
    irPara("/setup");
  };
  const trocarFerramenta = (id: string) => {
    const novo = new URLSearchParams(params);
    novo.set("ferramenta_id", id);
    setParams(novo, { replace: true });
  };
  const limparRetorno = () => {
    // Já no endereço do navegador (recarregar não reenvia um código já usado); depois, no do roteador.
    if (typeof window !== "undefined") {
      const agora = new URLSearchParams(window.location.search);
      if (["oauth_state", "oauth_code", "erro"].some((k) => agora.has(k))) {
        ["oauth_state", "oauth_code", "erro"].forEach((k) => agora.delete(k));
        const busca = agora.toString();
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${busca ? `?${busca}` : ""}${window.location.hash}`);
      }
    }
    const novo = new URLSearchParams(params);
    novo.delete("oauth_state");
    novo.delete("oauth_code");
    novo.delete("erro");
    setParams(novo, { replace: true });
  };

  return (
    <div data-identidade="via" className={s.pagina} data-testid="conectar-sistema-page">
      <header className={s.topo}>
        <Marca testId="conectar-marca" className="h-6 w-auto sm:h-7" />
        <Botao variante="discreto" tamanho="grande" className={s.botao} onClick={sair} data-testid="conectar-depois">
          Continuar depois
        </Botao>
      </header>
      <main className={s.palco}>
        {orgId ? (
          <ConversaConexao
            servicos={servicos}
            orgId={orgId}
            ferramentaId={ferramentaId}
            nome={primeiroNome(profile?.full_name)}
            empresa={org.data?.name ?? null}
            retorno={retorno}
            aoTrocarFerramenta={trocarFerramenta}
            aoLimparRetorno={limparRetorno}
            onTerminar={sair}
            aoIrPara={irParaOutraTela}
            atraso={atraso}
            contato={contato}
          />
        ) : null}
      </main>
    </div>
  );
}
