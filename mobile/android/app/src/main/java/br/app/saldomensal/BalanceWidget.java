package br.app.saldomensal;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

public final class BalanceWidget extends AppWidgetProvider {
    private static final Locale BR = new Locale("pt", "BR");
    private static final String TOGGLE = "br.app.saldomensal.TOGGLE";
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context);
    }

    @Override public void onDisabled(Context context) {
        Snapshot.prefs(context).edit().remove("visible").apply();
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (!TOGGLE.equals(intent.getAction())) {
            super.onReceive(context, intent);
            return;
        }
        SharedPreferences prefs = Snapshot.prefs(context);
        if (!prefs.contains("month")) return;
        prefs.edit().putBoolean("visible", !prefs.getBoolean("visible", false)).apply();
        refresh(context);
    }

    static void refresh(Context context) {
        SharedPreferences prefs = Snapshot.prefs(context);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.balance);
        String month = prefs.getString("month", null);
        Intent importer = new Intent(context, MainActivity.class);
        PendingIntent settings = PendingIntent.getActivity(context, 0, importer, FLAGS);
        views.setOnClickPendingIntent(R.id.importer, settings);
        String panel = prefs.getString("panel", null);
        PendingIntent app = PendingIntent.getActivity(context, 3, new Intent(context, FinanceActivity.class), FLAGS);
        views.setOnClickPendingIntent(R.id.open, panel == null ? app :
            PendingIntent.getActivity(context, 1, new Intent(Intent.ACTION_VIEW, Uri.parse(panel))
                .addCategory(Intent.CATEGORY_BROWSABLE), FLAGS));

        views.setViewVisibility(R.id.toggle, month == null ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.month, context.getString(R.string.app_name));
        views.setTextViewText(R.id.amount, context.getString(R.string.hidden));
        views.setTextViewText(R.id.stamp, context.getString(R.string.empty));
        if (month != null) {
            boolean shown = prefs.getBoolean("visible", false);
            String title = YearMonth.parse(month).format(DateTimeFormatter.ofPattern("MMMM 'de' uuuu", BR));
            views.setTextViewText(R.id.month, "Saldo de " + title);
            String stamp = Instant.parse(prefs.getString("stamp", ""))
                .atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("dd/MM/uuuu HH:mm", BR));
            views.setTextViewText(R.id.stamp, "Atualizado em " + stamp);
            if (shown) {
                BigDecimal amount = BigDecimal.valueOf(prefs.getLong("cents", 0), 2);
                views.setTextViewText(R.id.amount, NumberFormat.getCurrencyInstance(BR).format(amount));
            }
            views.setTextViewText(R.id.toggle, context.getString(shown ? R.string.hide : R.string.reveal));
            Intent toggle = new Intent(context, BalanceWidget.class).setAction(TOGGLE);
            views.setOnClickPendingIntent(R.id.toggle, PendingIntent.getBroadcast(context, 2, toggle, FLAGS));
        }
        AppWidgetManager.getInstance(context).updateAppWidget(new ComponentName(context, BalanceWidget.class), views);
    }
}
