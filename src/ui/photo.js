import { readReceipt } from "../services/receipt-reader.js";
import { receiptSuggestion } from "../domain/receipt.js";

export function setupPhoto() {
  const root = /** @type {HTMLElement} */ (document.getElementById("photo-entry"));
  const form = /** @type {HTMLFormElement} */ (document.getElementById("tx-form"));
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.id = "photo-input";
  input.setAttribute("capture", "environment");
  input.hidden = true;
  const gallery = /** @type {HTMLInputElement} */ (input.cloneNode());
  gallery.removeAttribute("capture");
  gallery.id = "photo-file";
  const camera = document.createElement("button");
  const choose = document.createElement("button");
  const remove = document.createElement("button");
  const apply = document.createElement("button");
  for (const button of [camera, choose, remove, apply]) button.type = "button";
  camera.textContent = "Fotografar comprovante";
  choose.textContent = "Escolher imagem";
  apply.textContent = "Preencher com a leitura";
  remove.textContent = "Remover foto";
  camera.onclick = () => input.click();
  choose.onclick = () => gallery.click();
  const preview = document.createElement("div");
  const image = document.createElement("img");
  image.alt = "Comprovante selecionado";
  const message = document.createElement("p");
  message.setAttribute("role", "status");
  preview.append(image, message, apply, remove);
  root.append(input, gallery, camera, choose, preview);
  let url = "";
  let revision = 0;
  // Ao trocar a foto, desfaça apenas sugestões que o usuário não editou.
  /** @type {Map<HTMLInputElement, {before: string, applied: string}>} */
  const suggestions = new Map();
  form.addEventListener("input", event => {
    if (event.target instanceof window.HTMLInputElement) suggestions.delete(event.target);
  });
  /** @type {AbortController | undefined} */
  let reading;
  function reset() {
    revision++;
    suggestions.clear();
    reading?.abort();
    reading = undefined;
    if (url) URL.revokeObjectURL(url);
    url = "";
    image.removeAttribute("src");
    preview.hidden = apply.hidden = true;
    apply.onclick = null;
    message.textContent = "";
  }
  reset();
  function discardPhoto() {
    for (const [field, { before, applied }] of suggestions) {
      if (field.value === applied) {
        field.value = before;
        field.dispatchEvent(new window.Event("input", { bubbles: true }));
      }
    }
    reset();
  }
  remove.onclick = discardPhoto;

  /** @param {File} file */
  async function read(file) {
    discardPhoto();
    const current = revision;
    preview.hidden = false;
    if (!file.type.startsWith("image/")) {
      message.textContent = "Escolha uma foto em formato de imagem.";
      return;
    }
    try {
      url = URL.createObjectURL(file);
      image.src = url;
      message.textContent = "Lendo neste aparelho… A foto não será salva.";
      reading = new AbortController();
      const result = receiptSuggestion(await readReceipt(file, reading.signal));
      if (current !== revision) return;
      const found = Object.entries(result).filter(([, value]) => value);
      if (!found.length) {
        message.textContent = "Nenhum dado reconhecido. Tente uma foto mais nítida ou preencha os campos abaixo.";
        return;
      }
      message.textContent = found.map(([name, value]) => name === "amount" ? "R$ " + value : value)
        .join(" · ") + ". Confira a leitura antes de usar. Escolha entrada ou saída no formulário.";
      apply.hidden = false;
      apply.onclick = () => {
        for (const [name, value] of found) {
          const field = /** @type {HTMLInputElement} */ (form.elements.namedItem(name));
          const before = field.value;
          field.value = value;
          field.dispatchEvent(new window.Event("input", { bubbles: true }));
          suggestions.set(field, { before, applied: field.value });
        }
        apply.hidden = true;
        message.textContent = "Confira o tipo, a categoria e os dados preenchidos antes de salvar.";
        form.querySelector("select")?.focus();
      };
    } catch {
      if (current === revision) message.textContent = "Não foi possível ler a foto. Use a imagem como referência para preencher os campos.";
    }
  }
  for (const picker of [input, gallery]) {
    picker.onchange = () => {
      const file = picker.files?.[0];
      picker.value = "";
      if (file) void read(file);
    };
  }
  return reset;
}
