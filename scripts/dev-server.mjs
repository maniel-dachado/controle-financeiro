import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const HOST = "127.0.0.1"; // Apenas sua máquina (mais seguro que 0.0.0.0)
const PORT = Number(process.env.PORT) || 8080;

// Navegadores exigem Content-Type correto para executar ES Modules (.js)
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".gz": "application/gzip",
  ".png": "image/png",
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  const relativePath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const filePath = path.resolve(ROOT_DIR, relativePath);

  // Proteção contra path traversal (ex.: tentar acessar /../../Windows/...)
  const isInsideRoot = filePath === ROOT_DIR || filePath.startsWith(ROOT_DIR + path.sep);
  if (!isInsideRoot) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Acesso negado.");
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      const status = err.code === "ENOENT" ? 404 : 500;
      res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(status === 404 ? "Arquivo não encontrado." : "Erro ao ler arquivo.");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  });
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`A porta ${PORT} já está em uso. Tente outra com: PORT=8081 npm run dev`);
    process.exit(1);
  }
  console.error("Erro no servidor:", err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Controle Financeiro rodando em http://${HOST}:${PORT}`);
  console.log("Pressione Ctrl + C para encerrar.");
});
