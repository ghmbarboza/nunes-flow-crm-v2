import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { EmailHtmlFrame } from "@/components/email/EmailHtmlFrame";
import { documentoDoEmail } from "@/lib/emailHtml";

const montar = (html: string, titulo?: string) => {
  const { container } = render(<EmailHtmlFrame html={html} titulo={titulo} />);
  return container.querySelector("iframe") as HTMLIFrameElement;
};

/** Espera o load que o próprio jsdom dispara no iframe, para ele não cair no meio do teste. */
const montarCarregado = async (html: string) => {
  const iframe = montar(html);
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return iframe;
};

/** No jsdom o layout não existe: a altura é simulada no getter do protótipo, que é o que o quadro lê. */
const simularAltura = (_iframe: HTMLIFrameElement, px: number) => {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(px);
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("EmailHtmlFrame", () => {
  it("é um iframe isolado sem script, com o documento limpo no srcdoc", () => {
    const html = '<p>Oi</p><img src=x onerror="alert(1)">';
    const iframe = montar(html, "E-mail da Ana");
    expect(iframe).not.toBeNull();
    expect(iframe.getAttribute("sandbox")).toBe("allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(iframe.getAttribute("srcdoc")).toBe(documentoDoEmail(html));
    expect(iframe.getAttribute("srcdoc")).not.toContain("onerror");
    expect(iframe.getAttribute("title")).toBe("E-mail da Ana");
    expect(iframe.style.width === "" || iframe.style.width === "100%").toBe(true);
    expect(iframe.className).toContain("w-full");
  });

  it("tem título padrão para leitor de tela", () => {
    expect(montar("<p>x</p>").getAttribute("title")).toBe("Conteúdo do e-mail");
  });

  it("ajusta a altura ao conteúdo, entre 80 e 2000 px", async () => {
    const iframe = await montarCarregado("<p>x</p>");
    simularAltura(iframe, 0);
    fireEvent.load(iframe);
    expect(iframe.style.height).toBe("80px");

    simularAltura(iframe, 640);
    fireEvent.load(iframe);
    expect(iframe.style.height).toBe("640px");

    simularAltura(iframe, 9000);
    fireEvent.load(iframe);
    expect(iframe.style.height).toBe("2000px");
  });

  it("mede de novo quando uma imagem termina de carregar", async () => {
    const iframe = await montarCarregado("<p>x</p>");
    const doc = iframe.contentDocument as Document;
    const img = doc.createElement("img");
    Object.defineProperty(img, "complete", { configurable: true, value: false });
    doc.body.appendChild(img);

    simularAltura(iframe, 300);
    fireEvent.load(iframe);
    expect(iframe.style.height).toBe("300px");

    simularAltura(iframe, 900);
    act(() => { img.dispatchEvent(new Event("load")); });
    expect(iframe.style.height).toBe("900px");
  });

  it("conteúdo que sobrescreve nomes do document não quebra a medição", async () => {
    const iframe = await montarCarregado("<p>x</p>");
    const doc = iframe.contentDocument as Document;
    doc.body.innerHTML = '<img name="querySelectorAll"><img name="documentElement"><form name="scrollingElement"></form>';
    simularAltura(iframe, 700);
    fireEvent.load(iframe);
    expect(iframe.style.height).toBe("700px");
  });

  it("se a leitura da altura falhar, fica a altura mínima", async () => {
    const iframe = await montarCarregado("<p>x</p>");
    simularAltura(iframe, 500);
    fireEvent.load(iframe);
    expect(iframe.style.height).toBe("500px");
    vi.restoreAllMocks();
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => {
      throw new Error("sem acesso");
    });
    fireEvent.load(iframe);
    expect(iframe.style.height).toBe("80px");
  });
});
