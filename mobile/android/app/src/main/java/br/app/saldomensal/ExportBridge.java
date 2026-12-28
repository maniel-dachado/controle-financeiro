package br.app.saldomensal;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;

/** O conteúdo fica em memória até o usuário escolher um destino no Android. */
public final class ExportBridge {
    private static final int CREATE_JSON = 602;
    private final Activity activity;
    private String pending;
    private boolean writing;

    public ExportBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void saveJson(String filename, String jsonString) {
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            if (writing || pending != null) {
                notifyUser("Aguarde a exportação em andamento.");
                return;
            }
            if (filename == null || !filename.matches("[a-zA-Z0-9_-]{1,100}\\.json") ||
                    jsonString == null || jsonString.isEmpty()) {
                notifyUser("Dados de exportação inválidos.");
                return;
            }
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json")
                // O seletor de restauração também só acessa destinos locais.
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .putExtra(Intent.EXTRA_TITLE, filename);
            pending = jsonString;
            try {
                activity.startActivityForResult(intent, CREATE_JSON);
            } catch (RuntimeException failure) {
                pending = null;
                notifyUser("Não foi possível abrir o seletor de arquivos.");
            }
        });
    }

    public boolean onActivityResult(int request, int result, Intent data) {
        if (request != CREATE_JSON) return false;
        String content = pending;
        pending = null;
        if (result != Activity.RESULT_OK) {
            notifyUser("Exportação cancelada.");
            return true;
        }
        Uri destination = data == null ? null : data.getData();
        if (content == null || destination == null || !"content".equals(destination.getScheme())) {
            notifyUser("Exportação interrompida. Escolha o arquivo novamente.");
            return true;
        }
        writing = true;
        new Thread(() -> {
            try {
                writeJson(destination, content);
                activity.runOnUiThread(() -> finish("Arquivo JSON salvo."));
            } catch (IOException | RuntimeException failure) {
                activity.runOnUiThread(() -> finish("Falha ao salvar. Descarte o arquivo incompleto e tente novamente."));
            }
        }, "ExportJson").start();
        return true;
    }

    private void writeJson(Uri destination, String content) throws IOException {
        try (OutputStream stream = activity.getContentResolver().openOutputStream(destination, "wt")) {
            if (stream == null) throw new IOException();
            try (Writer writer = new OutputStreamWriter(stream, StandardCharsets.UTF_8)) {
                writer.write(content);
            }
        }
    }

    private void finish(String message) {
        writing = false;
        notifyUser(message);
    }

    private void notifyUser(String message) {
        Toast.makeText(activity.getApplicationContext(), message, Toast.LENGTH_LONG).show();
    }
}
