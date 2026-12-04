import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Avatar, Botao, Campo, Cartao, CartaoTopo, Esqueleto, type Classes } from "@/components/via";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { MSG_ARQUIVO_GRANDE_DEMAIS, TIPOS_FOTO_DE_PERFIL, arquivoGrandeDemais, conferirFotoDePerfil } from "@/lib/limitesDeArquivo";
import estilos from "./perfil/Perfil.module.css";

const s = estilos as Classes<"foto" | "acoesDaFoto" | "regraDaFoto">;

/** Seu perfil (/settings/perfil): nome, foto, telefone e o link para trocar a senha. */
export default function PerfilSettings() {
  const { user, profile, refreshProfile } = useAuth();
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
  });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Redefinição de senha: só por link de e-mail. A troca na tela saiu na validação de
  // UX de 2026-07-30: dois caminhos confundiam, e o link serve também para quem
  // esqueceu a senha atual.
  const [sendingReset, setSendingReset] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setForm({
      full_name: profile.full_name ?? "",
      email: profile.email ?? "",
      phone: profile.phone ?? "",
    });
    setAvatarUrl(profile.avatar_url ?? null);
    setLoading(false);
  }, [profile]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Permite reselecionar o mesmo arquivo numa próxima vez.
    e.target.value = "";
    if (!file || !user) return;
    // O bucket recusa de qualquer jeito; conferir antes dá a frase certa.
    const erroDaFoto = conferirFotoDePerfil(file);
    if (erroDaFoto) {
      toast.error(erroDaFoto);
      return;
    }

    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "png").toLowerCase();
      const path = `${user.id}/avatar.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, file, { upsert: true, contentType: file.type });

      if (uploadError) throw uploadError;

      const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
      // Cache-busting para refletir a nova imagem imediatamente.
      const publicUrl = `${pub.publicUrl}?t=${Date.now()}`;

      const { error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: publicUrl, updated_at: new Date().toISOString() })
        .eq("id", user.id);

      if (updateError) throw updateError;

      setAvatarUrl(publicUrl);
      await refreshProfile();
      toast.success("Foto de perfil atualizada com sucesso.");
    } catch (err) {
      // O limite global do Storage pode ser menor que o da pasta.
      toast.error(arquivoGrandeDemais(err) ? MSG_ARQUIVO_GRANDE_DEMAIS : "Não foi possível atualizar a foto de perfil.");
    } finally {
      setUploading(false);
    }
  };

  const handleChange = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    if (error) {
      toast.error("Não foi possível salvar as alterações.");
      setSaving(false);
      return;
    }

    await refreshProfile();
    setSaving(false);
    // O aviso fica: o formulário não muda depois de salvar, e nada mais mostra que gravou.
    toast.success("Informações atualizadas com sucesso.");
  };

  const handleSendResetLink = async () => {
    if (!user?.email) {
      toast.error("Sessão inválida. Entre novamente.");
      return;
    }
    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(user.email, {
        redirectTo: `${window.location.origin}/auth/reset-password`,
      });
      if (error) {
        toast.error("Não foi possível enviar o link de redefinição.");
        return;
      }
      toast.success(`Link de redefinição enviado para ${user.email}.`);
    } finally {
      setSendingReset(false);
    }
  };

  if (loading) {
    // A forma das duas seções, para a tela não pular quando o perfil chega.
    return (
      <div className="grid gap-6" aria-busy="true">
        <Cartao>
          <Esqueleto forma="texto" linhas={2} largura="50%" rotulo="Carregando seu perfil" />
          <Esqueleto forma="bloco" altura={220} />
        </Cartao>
        <Cartao>
          <Esqueleto forma="texto" linhas={2} largura="70%" />
        </Cartao>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <Cartao ariaLabelledby="perfil-dados-titulo">
        <CartaoTopo
          id="perfil-dados-titulo"
          nivel={2}
          titulo="Informações pessoais"
          apoio="Atualize sua foto e seus dados de cadastro."
        />

        <div className={s.foto}>
          <Avatar nome={form.full_name || "?"} src={avatarUrl} tamanho="gg" />
          <div className={s.acoesDaFoto}>
            <input
              ref={fileInputRef}
              type="file"
              accept={TIPOS_FOTO_DE_PERFIL.join(",")}
              data-testid="foto-de-perfil-arquivo"
              className="hidden"
              onChange={handleAvatarChange}
            />
            <Botao
              variante="contorno"
              tamanho="compacto"
              carregando={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              Alterar foto
            </Botao>
            <p className={s.regraDaFoto}>PNG, JPG, WebP ou GIF, de até 5 MB.</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Campo
            id="full_name"
            rotulo="Nome completo"
            value={form.full_name}
            onChange={handleChange("full_name")}
            maxLength={120}
            autoComplete="name"
          />
          <Campo
            id="email"
            rotulo="E-mail"
            type="email"
            value={form.email}
            readOnly
            disabled
            dica="É o e-mail de acesso e não muda aqui."
          />
          {/* O campo "Empresa" (texto livre em profiles.company) saiu daqui: o nome real
              da empresa mora em organizations.name e é editado em Configurações › Empresa.
              Pedir duas vezes criava duas verdades. */}
          <Campo
            id="phone"
            rotulo="Telefone"
            type="tel"
            value={form.phone}
            onChange={handleChange("phone")}
            placeholder="(11) 99999-9999"
            maxLength={30}
            autoComplete="tel"
          />
        </div>

        <div className="flex justify-end">
          <Botao onClick={handleSave} carregando={saving} data-testid="general-save">
            Salvar alterações
          </Botao>
        </div>
      </Cartao>

      {/* Senha só pelo link por e-mail (validação de UX de 2026-07-30): é o único caminho,
          por isso a frase diz para onde ele vai, sem oferecer escolha. */}
      <Cartao ariaLabelledby="perfil-senha-titulo" data-testid="perfil-senha">
        <CartaoTopo
          id="perfil-senha-titulo"
          nivel={2}
          titulo="Senha"
          apoio={
            <>
              Para criar uma senha nova, enviamos um link por e-mail para{" "}
              <strong className="font-medium">{user?.email ?? "o endereço da sua conta"}</strong>.
            </>
          }
          acao={
            <Botao variante="contorno" carregando={sendingReset} onClick={handleSendResetLink}>
              Enviar link
            </Botao>
          }
        />
      </Cartao>
    </div>
  );
}
