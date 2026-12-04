import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Aviso, Botao, BotaoLink, CampoSenha } from "@/components/via";
import { CartaoConta, classesConta as s, RegrasDaSenha } from "@/components/auth/CartaoConta";
import { traduzirErroConta } from "@/components/auth/erros";
import { PalcoConta } from "@/components/auth/PalcoConta";
import { conferirSenha, ERRO_SENHA_LONGA, ERRO_SENHA_NOVA, senhaLongaDemais } from "@/components/auth/validacao";

const ID_REGRAS = "new_password-regras";

type Status = "checking" | "ready" | "invalid";

/**
 * Tela dedicada de redefinição de senha, no palco "Presença" (sem passagem).
 *
 * O Supabase entrega o token do link de recuperação no HASH da URL
 * (`#access_token=...&type=recovery`). Com `detectSessionInUrl` (default), o
 * client troca esse hash por uma sessão de recuperação e dispara o evento
 * PASSWORD_RECOVERY: é essa sessão que autoriza o `updateUser({ password })`.
 * Detectamos o fluxo por qualquer um dos sinais (hash, evento ou sessão ativa).
 */
export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>("checking");
  const [form, setForm] = useState({ next: "", confirm: "" });
  const [saving, setSaving] = useState(false);
  const [erroCampo, setErroCampo] = useState<{ campo: "next" | "confirm"; mensagem: string } | null>(null);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const campoSenha = useRef<HTMLInputElement>(null);

  // A lista da senha descreve o campo, junto com o erro, como no Criar conta. O React só reescreve
  // o `aria-describedby` quando o erro muda: a cada render, a lista volta para o atributo.
  useLayoutEffect(() => {
    const el = campoSenha.current;
    if (!el) return;
    const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== ID_REGRAS);
    el.setAttribute("aria-describedby", [...ids, ID_REGRAS].join(" "));
  });

  // O botão só liga com a lista toda marcada e a confirmação preenchida.
  const bloqueada = !conferirSenha(form.next).ok || form.confirm.length === 0;

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const isRecoveryHash = hash.get("type") === "recovery" && !!hash.get("access_token");
    if (isRecoveryHash) setStatus("ready");

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setStatus("ready");
    });

    // getSession() resolve após o client processar o hash: se há sessão
    // (de recuperação ou normal), libera o form; sem sessão e sem hash de
    // recovery, o link é inválido/expirado.
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setStatus("ready");
      else if (!isRecoveryHash) setStatus("invalid");
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  const focar = (id: string) => setTimeout(() => document.getElementById(id)?.focus({ preventScroll: true }), 60);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setErroGeral(null);
    // Defesa: o botão já não liga com a senha fora da lista. Passar de 72 bytes ele não vê.
    if (!conferirSenha(form.next).ok || senhaLongaDemais(form.next)) {
      setErroCampo({ campo: "next", mensagem: senhaLongaDemais(form.next) ? ERRO_SENHA_LONGA : ERRO_SENHA_NOVA });
      focar("new_password");
      return;
    }
    if (form.next !== form.confirm) {
      setErroCampo({ campo: "confirm", mensagem: "As senhas não são iguais. Digite a mesma senha nos dois campos." });
      focar("confirm_password");
      return;
    }

    setSaving(true);
    setErroCampo(null);
    let falha: unknown = null;
    try {
      const { error } = await supabase.auth.updateUser({ password: form.next });
      falha = error;
    } catch (e) {
      falha = e;
    }
    setSaving(false);

    if (falha) {
      const problema = traduzirErroConta(falha, "redefinir");
      if (problema.acao === "novo-link") {
        // A sessão do link acabou: a tela vira "Este link não vale mais" (o foco vai para o título).
        setStatus("invalid");
      } else if (problema.campo === "senha") {
        setErroCampo({ campo: "next", mensagem: problema.mensagem });
        focar("new_password");
      } else {
        setErroGeral(problema.mensagem);
      }
      return;
    }
    toast.success("Senha nova salva.");
    navigate("/", { replace: true });
  };

  return (
    <PalcoConta tela={status}>
      {status === "checking" ? (
        <CartaoConta
          idTitulo="reset-titulo"
          titulo="Conferindo o link"
          subtitulo="Só um instante."
          anuncio="Conferindo o link…"
          testId="reset-conferindo"
        />
      ) : status === "invalid" ? (
        <CartaoConta
          idTitulo="reset-titulo"
          titulo="Este link não vale mais"
          subtitulo="O link de senha nova venceu ou já foi usado. Peça outro em Entrar, na opção “Esqueceu a senha?”."
          testId="reset-invalido"
        >
          <BotaoLink to="/auth" tamanho="grande" largo data-bloco="2">
            Ir para Entrar
          </BotaoLink>
        </CartaoConta>
      ) : (
        <CartaoConta
          idTitulo="reset-titulo"
          titulo="Crie uma senha nova"
          subtitulo="Depois de salvar, você entra direto na sua conta."
          anuncio={saving ? "Salvando a senha nova…" : ""}
          testId="reset-pronto"
        >
          <form className={`${s.form} ${s.formLista}`} onSubmit={handleSubmit} noValidate>
            <CampoSenha
              ref={campoSenha}
              id="new_password"
              rotulo="Senha nova"
              autoComplete="new-password"
              value={form.next}
              onChange={(e) => {
                setForm((p) => ({ ...p, next: e.target.value }));
                if (erroCampo?.campo === "next") setErroCampo(null);
              }}
              placeholder="Crie uma senha"
              erro={erroCampo?.campo === "next" ? erroCampo.mensagem : undefined}
            />
            <RegrasDaSenha senha={form.next} id={ID_REGRAS} />
            <CampoSenha
              id="confirm_password"
              rotulo="Confirme a senha nova"
              rotuloMostrar="Mostrar a confirmação da senha"
              rotuloOcultar="Ocultar a confirmação da senha"
              autoComplete="new-password"
              value={form.confirm}
              onChange={(e) => {
                setForm((p) => ({ ...p, confirm: e.target.value }));
                if (erroCampo?.campo === "confirm") setErroCampo(null);
              }}
              placeholder="Digite a senha de novo"
              erro={erroCampo?.campo === "confirm" ? erroCampo.mensagem : undefined}
            />
            {erroGeral ? (
              <Aviso tom="erro" compacto>
                {erroGeral}
              </Aviso>
            ) : null}
            <Botao
              type="submit"
              tamanho="grande"
              largo
              disabled={bloqueada && !saving}
              carregando={saving}
              data-bloco="2"
              data-testid="reset-salvar"
            >
              {saving ? "Salvando" : "Salvar a senha nova"}
            </Botao>
          </form>
        </CartaoConta>
      )}
    </PalcoConta>
  );
}
