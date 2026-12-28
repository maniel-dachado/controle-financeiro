package br.app.saldomensal;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.JsonReader;
import android.util.JsonToken;

import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.util.HashSet;
import java.util.Set;

final class Snapshot {
    private String month, stamp, panel;
    private long cents;

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("summary", Context.MODE_PRIVATE);
    }

    void save(Context context) {
        // Limpa também a preferência de visibilidade ao substituir o resumo.
        prefs(context).edit().clear().putString("month", month)
            .putString("stamp", stamp).putLong("cents", cents).putString("panel", panel).apply();
        BalanceWidget.refresh(context);
    }

    String confirmation() {
        return "Usar o saldo de " + month.substring(5) + "/" + month.substring(0, 4)
            + " em todos os widgets? O valor ficará oculto.\n\n"
            + (panel == null ? "Sem link para o painel." :
                "Ao tocar no saldo, o navegador abrirá:\n" + panel + "\n\nConfirme apenas se reconhecer esse endereço.");
    }

    private static String string(JsonReader reader) throws IOException {
        if (reader.peek() != JsonToken.STRING) throw new IOException();
        return reader.nextString();
    }

    private static long integer(JsonReader reader) throws IOException {
        if (reader.peek() != JsonToken.NUMBER) throw new IOException();
        long value = Long.parseLong(reader.nextString());
        if (value < -9007199254740991L || value > 9007199254740991L) throw new IOException();
        return value;
    }

    private static String panelUrl(String raw) {
        try {
            URI uri = URI.create(raw);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getRawUserInfo() != null || uri.getPort() == 0 || uri.getPort() > 65535) return null;
            return "https://" + uri.getRawAuthority() + uri.getRawPath() + "?widget=1";
        } catch (IllegalArgumentException invalidUrl) {
            return null;
        }
    }

    static Snapshot read(InputStream in) throws IOException {
        if (in == null) throw new IOException();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buffer = new byte[1024];
        int count;
        while ((count = in.read(buffer)) != -1) {
            if (bytes.size() + count > 8192) throw new IOException();
            bytes.write(buffer, 0, count);
        }

        Snapshot data = new Snapshot();
        Set<String> seen = new HashSet<>();
        try (JsonReader json = new JsonReader(new InputStreamReader(
                new ByteArrayInputStream(bytes.toByteArray()), StandardCharsets.UTF_8.newDecoder()))) {
            json.beginObject();
            while (json.hasNext()) {
                String key = json.nextName();
                if (!seen.add(key)) throw new IOException();
                switch (key) {
                    case "schemaVersion":
                        if (integer(json) != 1) throw new IOException();
                        break;
                    case "kind":
                        if (!"finance-widget".equals(string(json))) throw new IOException();
                        break;
                    case "month":
                        data.month = string(json);
                        if (!data.month.matches("[0-9]{4}-[0-9]{2}") ||
                            YearMonth.parse(data.month).getYear() < 1) throw new IOException();
                        break;
                    case "balanceCents":
                        data.cents = integer(json);
                        break;
                    case "updatedAt":
                        OffsetDateTime updated = OffsetDateTime.parse(string(json));
                        // Rejeita anos expandidos antes da conversão para o fuso do aparelho.
                        if (updated.getYear() < 1 || updated.getYear() > 9999) throw new IOException();
                        data.stamp = updated.toInstant().toString();
                        break;
                    case "appUrl":
                        if (json.peek() == JsonToken.NULL) json.nextNull();
                        else data.panel = panelUrl(string(json));
                        break;
                    default: throw new IOException();
                }
            }
            json.endObject();
            if (seen.size() != 6 || json.peek() != JsonToken.END_DOCUMENT) throw new IOException();
        }
        return data;
    }
}
