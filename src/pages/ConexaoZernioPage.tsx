import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { avisarConexaoZernio, lerRetornoZernio, nomeDaPlataforma } from "@/lib/conexaoZernio";
import { Marca } from "@/components/Marca";

/**
 * /conexao/zernio — onde o login do Zernio devolve a pessoa.
 *
 * Abre na aba que o "Conectar" criou. Não precisa de login nem do guard do
 * setup (a aba só traz o resultado): lê a query string, avisa a tela que abriu
 * o login (BroadcastChannel) e se fecha. Se o navegador não deixar fechar,
 * diz para voltar à aba do CRM, que já atualizou sozinha.
 */
export default function ConexaoZernioPage() {
  const [params] = useSearchParams();
  const resultado = useMemo(() => lerRetornoZernio(params), [params]);
  const [avisou, setAvisou] = useState(false);
  const [fechou, setFechou] = useState(false);

  useEffect(() => {
    if (!resultado) return;
    setAvisou(avisarConexaoZernio(resultado));
    if (!resultado.ok) return;
    // Conectou: a aba se fecha sozinha (foi aberta por script, então pode).
    const t = setTimeout(() => {
      try { window.close(); } catch { /* o navegador decide */ }
      setFechou(true);
    }, 1400);
    return () => clearTimeout(t);
  }, [resultado]);

  const canal = nomeDaPlataforma(resultado?.platform ?? "");

  return (
    <div className="via-conversa-fundo flex min-h-[100dvh] flex-col" data-testid="conexao-zernio">
      <header className="flex items-center px-6 py-4 sm:px-8">
        <Marca />
      </header>
      <main className="flex flex-1 items-center justify-center px-6 pb-[12vh]">
        <div className="via-setup-tela w-full max-w-md text-center">
          {!resultado ? (
            <>
              <h1 className="text-[21px] font-medium tracking-[-0.015em] text-[var(--via-text-primary)]">Nada para fazer aqui</h1>
              <p className="mt-2 text-sm text-[var(--via-text-muted)]">
                Esta página só recebe a volta do login do Zernio. Para conectar um canal, vá em{" "}
                <Link to="/whatsapp" className="underline underline-offset-4">Canais</Link>.
              </p>
            </>
          ) : resultado.ok ? (
            <>
              <span className="via-check-pop mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-via-navy text-white" aria-hidden>
                <CheckCircle2 className="h-7 w-7" strokeWidth={1.5} />
              </span>
              <h1 className="mt-5 text-[21px] font-medium tracking-[-0.015em] text-[var(--via-text-primary)]" data-testid="conexao-zernio-ok">
                {canal} conectado{resultado.username ? ` — ${resultado.username}` : ""}
              </h1>
              <p className="mt-2 text-sm text-[var(--via-text-muted)]">
                {avisou
                  ? fechou
                    ? "Pode fechar esta aba e voltar para o Flow CRM — o canal já aparece lá."
                    : "Fechando esta aba… o Flow CRM já atualizou."
                  : "Volte para a aba do Flow CRM e clique em Atualizar para ver o canal."}
              </p>
            </>
          ) : (
            <>
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[rgba(10,31,59,0.06)] text-[var(--via-text-primary)]" aria-hidden>
                <AlertTriangle className="h-7 w-7" strokeWidth={1.5} />
              </span>
              <h1 className="mt-5 text-[21px] font-medium tracking-[-0.015em] text-[var(--via-text-primary)]" data-testid="conexao-zernio-erro">
                O Zernio não conectou {canal === "o canal" ? "o canal" : `o ${canal}`}
              </h1>
              <p className="mt-2 text-sm text-[var(--via-text-muted)]">
                {resultado.mensagem ?? (resultado.erro === "oauth_denied" ? "A autorização foi recusada na plataforma." : `Código: ${resultado.erro}.`)}
                {" "}
                {resultado.corrigivel ? "Volte para a aba do Flow CRM e tente de novo." : "Volte para a aba do Flow CRM; se continuar, confira a conta no painel do Zernio."}
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
