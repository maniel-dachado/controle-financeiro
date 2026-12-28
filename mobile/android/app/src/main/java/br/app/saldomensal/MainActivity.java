package br.app.saldomensal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Button;
import android.widget.TextView;
import java.io.IOException;
import java.io.InputStream;

public final class MainActivity extends Activity {
    private static final int PICK = 10;
    private TextView status;
    private Button pick;

    @Override protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        setContentView(R.layout.main);
        status = findViewById(R.id.status);
        pick = findViewById(R.id.pick);
        pick.setOnClickListener(view -> {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*")
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true);
            try {
                startActivityForResult(intent, PICK);
            } catch (ActivityNotFoundException unavailable) {
                status.setText("Não há seletor de arquivos disponível neste aparelho.");
            }
        });
        findViewById(R.id.clear).setOnClickListener(view -> new AlertDialog.Builder(this)
            .setMessage("Apagar o resumo local de todos os widgets?")
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Apagar", (dialog, which) -> {
                Snapshot.prefs(this).edit().clear().apply();
                BalanceWidget.refresh(this);
                status.setText("Resumo apagado. O arquivo original foi preservado.");
            }).show());
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK || result != RESULT_OK || data == null) return;
        Uri file = data.getData();
        if (file == null || !"content".equals(file.getScheme())) return;
        pick.setEnabled(false);
        status.setText("Conferindo o arquivo…");
        new Thread(() -> {
            final Snapshot snapshot;
            try (InputStream in = getContentResolver().openInputStream(file)) {
                snapshot = Snapshot.read(in);
            } catch (IOException | RuntimeException failure) {
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    pick.setEnabled(true);
                    status.setText("Arquivo inválido ou indisponível. Escolha o resumo JSON do widget.");
                });
                return;
            }
            runOnUiThread(() -> confirm(snapshot));
        }).start();
    }

    private void confirm(Snapshot snapshot) {
        if (isFinishing() || isDestroyed()) return;
        pick.setEnabled(true);
        status.setText("");
        new AlertDialog.Builder(this).setMessage(snapshot.confirmation())
            .setNegativeButton("Cancelar", null)
            .setPositiveButton("Importar", (dialog, which) -> {
                snapshot.save(this);
                status.setText("Resumo atualizado. Saldo oculto em todos os widgets.");
            }).show();
    }
}
