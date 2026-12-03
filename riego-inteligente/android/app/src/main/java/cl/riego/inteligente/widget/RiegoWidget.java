package cl.riego.inteligente.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import cl.riego.inteligente.MainActivity;
import cl.riego.inteligente.R;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/**
 * Widget de la pantalla de inicio: la tarjeta de color con el número grande, la frase del pasto y el pasto mascota
 * asomándose desde abajo. Se redibuja cuando la app o el worker dejan datos nuevos y, además, cada 30 min (así cambia
 * de día aunque nadie lo actualice). Un toque abre la app.
 */
public class RiegoWidget extends AppWidgetProvider {

    /** Más ancho que esto (respecto del alto): el pasto va a la derecha y el texto a la izquierda. */
    private static final float WIDE_RATIO = 1.6f;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle newOptions) {
        render(context, manager, new int[] { id });
    }

    /** Redibuja todos los widgets puestos en la pantalla de inicio. */
    public static void refreshAll(Context context) {
        render(context, AppWidgetManager.getInstance(context), ids(context));
    }

    /**
     * Redibuja el widget en cuanto el worker en segundo plano deja datos nuevos. El worker (runner/background.ts) corre
     * en el mismo proceso y escribe en su almacén (CapacitorKV), pero no puede llamar al widget: por eso se escucha su
     * clave. Devuelve a quien escucha, que hay que conservar (SharedPreferences no lo retiene).
     */
    public static SharedPreferences.OnSharedPreferenceChangeListener watchRunner(Context context) {
        Context app = context.getApplicationContext();
        SharedPreferences.OnSharedPreferenceChangeListener listener = (prefs, key) -> {
            if (WidgetFrames.KEY.equals(key)) refreshAll(app);
        };
        app.getSharedPreferences(WidgetFrames.RUNNER_PREFS, Context.MODE_PRIVATE).registerOnSharedPreferenceChangeListener(listener);
        return listener;
    }

    /** Los widgets de esta app que están en la pantalla de inicio. */
    static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, RiegoWidget.class));
    }

    private static void render(Context context, AppWidgetManager manager, int[] ids) {
        if (ids.length == 0) return;
        WidgetFrames.Frame frame = WidgetFrames.forToday(context);
        for (int id : ids) manager.updateAppWidget(id, viewsFor(context, manager.getAppWidgetOptions(id), frame));
    }

    /** Android 12+: una versión para cada tamaño en que se puede ver el widget (vertical y horizontal). */
    private static RemoteViews viewsFor(Context context, Bundle options, WidgetFrames.Frame frame) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ArrayList<SizeF> sizes = sizesOf(options);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> bySize = new HashMap<>();
                for (SizeF size : sizes) bySize.put(size, build(context, frame, size.getWidth(), size.getHeight()));
                return new RemoteViews(bySize);
            }
        }
        // Tamaño en vertical: ancho mínimo y alto máximo (en dp).
        float width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        float height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return build(context, frame, width, height);
    }

    @SuppressWarnings("deprecation")
    private static ArrayList<SizeF> sizesOf(Bundle options) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF.class);
        }
        return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
    }

    /** La tarjeta para un tamaño (dp; 0 si no se conoce). */
    private static RemoteViews build(Context context, WidgetFrames.Frame frame, float widthDp, float heightDp) {
        boolean wide = widthDp > 0 && heightDp > 0 && widthDp >= heightDp * WIDE_RATIO;
        RemoteViews views = new RemoteViews(context.getPackageName(), wide ? R.layout.widget_riego_wide : R.layout.widget_riego);
        views.setInt(android.R.id.background, "setBackgroundResource", background(frame.tone));
        views.setImageViewResource(R.id.widget_icon, icon(frame.icon));
        views.setTextViewText(R.id.widget_value, frame.value);
        views.setTextViewText(R.id.widget_unit, frame.unit);
        views.setViewVisibility(R.id.widget_unit, frame.unit.isEmpty() ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.widget_phrase, frame.phrase);
        views.setViewVisibility(R.id.widget_phrase, frame.phrase.isEmpty() ? View.GONE : View.VISIBLE);
        views.setImageViewResource(R.id.widget_mascot, mascot(frame.mascot));
        views.setContentDescription(android.R.id.background, frame.label);
        views.setOnClickPendingIntent(android.R.id.background, openApp(context));

        if (heightDp > 0) {
            // Más alto, número más grande; y (Android 12+) el pasto crece con la tarjeta.
            float valueSp = heightDp >= 220 ? 44 : heightDp >= 160 ? 36 : 32;
            views.setTextViewTextSize(R.id.widget_value, TypedValue.COMPLEX_UNIT_SP, valueSp);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                float mascotDp = Math.max(60, Math.min(170, heightDp * (wide ? 0.62f : 0.54f)));
                views.setViewLayoutHeight(R.id.widget_mascot, mascotDp, TypedValue.COMPLEX_UNIT_DIP);
            }
        }
        return views;
    }

    private static PendingIntent openApp(Context context) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int background(String tone) {
        switch (tone) {
            case "water":
                return R.drawable.widget_bg_water;
            case "soon":
                return R.drawable.widget_bg_soon;
            case "rain":
                return R.drawable.widget_bg_rain;
            case "idle":
                return R.drawable.widget_bg_idle;
            default:
                return R.drawable.widget_bg_ok;
        }
    }

    private static int icon(String icon) {
        switch (icon) {
            case "drop":
                return R.drawable.widget_ic_drop;
            case "rain":
                return R.drawable.widget_ic_rain;
            case "clock":
                return R.drawable.widget_ic_clock;
            case "moon":
                return R.drawable.widget_ic_moon;
            default:
                return R.drawable.widget_ic_calendar;
        }
    }

    private static int mascot(String mood) {
        switch (mood) {
            case "happy":
                return R.drawable.widget_mascot_happy;
            case "thirsty":
                return R.drawable.widget_mascot_thirsty;
            case "wilted":
                return R.drawable.widget_mascot_wilted;
            case "sleep":
                return R.drawable.widget_mascot_sleep;
            default:
                return R.drawable.widget_mascot_content;
        }
    }
}
