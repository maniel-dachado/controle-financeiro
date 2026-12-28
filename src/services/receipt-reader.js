/** @typedef {{recognize: (file: File) => Promise<{data: {text: string}}>, terminate: () => Promise<unknown>}} Reader */
/** @typedef {{createWorker: (lang: string, mode: number, options: Record<string, string | boolean>) => Promise<Reader>}} Engine */
/** @type {Promise<Engine> | undefined} */
let loading;

/** @param {string} path */
const asset = path => new URL("../../node_modules/" + path, import.meta.url).href;

// Todos os recursos de reconhecimento vêm da mesma origem do app.
function loadEngine() {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = asset("tesseract.js/dist/tesseract.min.js");
      const timeout = setTimeout(unavailable, 30000);
      function unavailable() {
        clearTimeout(timeout);
        script.onerror = script.onload = null;
        loading = undefined;
        script.remove();
        reject(new Error("Leitor indisponível."));
      }
      script.onerror = unavailable;
      script.onload = () => {
        clearTimeout(timeout);
        const engine = /** @type {Window & {Tesseract?: Engine}} */ (window).Tesseract;
        if (typeof engine?.createWorker === "function") resolve(engine);
        else unavailable();
      };
      document.head.append(script);
    });
  }
  return loading;
}

/**
 * @param {File} file
 * @param {AbortSignal} [signal]
 */
export async function readReceipt(file, signal) {
  signal?.throwIfAborted();
  /** @type {Reader | undefined} */
  let worker;
  let stopped = false;
  /** @type {() => void} */
  let cancel = () => {};
  /** @type {Promise<never>} */
  const interrupted = new Promise((_resolve, reject) => {
    cancel = () => {
      stopped = true;
      reject(new Error("Leitura interrompida."));
    };
  });
  signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 120000);
  try {
    const engine = await Promise.race([loadEngine(), interrupted]);
    const pending = engine.createWorker("por", 1, {
      workerPath: asset("tesseract.js/dist/worker.min.js"),
      workerBlobURL: false,
      corePath: asset("tesseract.js-core"),
      langPath: asset("@tesseract.js-data/por/4.0.0_best_int"),
    });
    // O motor só disponibiliza terminate depois da inicialização.
    pending.then(reader => {
      if (stopped) return reader.terminate();
    }).catch(() => {});
    worker = await Promise.race([pending, interrupted]);
    const result = await Promise.race([worker.recognize(file), interrupted]);
    return result.data.text;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
    await worker?.terminate();
  }
}
