package cl.riego.inteligente.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextPaint;
import android.util.DisplayMetrics;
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
 * Widget de la pantalla de inicio: el jardín de la app en chico, con el número grande y la frase del pasto sobre el cielo,
 * la mascota entre las hojas y el agua que queda en la tierra. Se redibuja cuando la app o el worker dejan datos nuevos y, además, cada 30 min (así cambia
 * de día aunque nadie lo actualice). Un toque abre la app; tocar a la mascota la hace saltar (WidgetMotion).
 */
public class RiegoWidget extends AppWidgetProvider {

    /** Clave de sus datos en el almacén del worker (RUNNER_KV.widget en runner-protocol.ts). */
    public static final String RUNNER_KEY = WidgetFrames.KEY;

    /** Más ancho que esto (respecto del alto): el pasto va a la derecha y el texto a la izquierda. */
    private static final float WIDE_RATIO = 1.6f;

    /** Alto de la franja de tierra (widget_soil_height) y desde qué alto del widget se muestra. */
    private static final float SOIL_DP = 27;
    private static final float SOIL_MIN_DP = 160;
    /** Más bajo que esto (y sin ser ancho) no cabe la frase; más angosto, tampoco el icono junto al número. */
    private static final float PHRASE_MIN_DP = 145;
    private static final float ICON_MIN_DP = 130;
    /** Lo que mide la mascota en reposo, en unidades de su dibujo. */
    private static final float MASCOT_W = 208;
    private static final float MASCOT_H = 170;
    static final int NO_TOUCH = -1;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids, NO_TOUCH);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle newOptions) {
        render(context, manager, new int[] { id }, NO_TOUCH);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (WidgetMotion.ACTION_TOUCH.equals(intent.getAction())) touched(context.getApplicationContext());
        else super.onReceive(context, intent);
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Runnable calmDown;
    private static int touches;

    /** Tocaron a la mascota: reacciona, contesta y, cuando termina la vuelta de sus vaivenes, sigue como antes. */
    private static void touched(Context context) {
        if (calmDown != null) MAIN.removeCallbacks(calmDown);
        render(context, AppWidgetManager.getInstance(context), ids(context), touches++);
        calmDown = () -> {
            calmDown = null;
            refreshAll(context);
        };
        MAIN.postDelayed(calmDown, WidgetMotion.LOOP_MS);
    }

    /** Redibuja todos los widgets puestos en la pantalla de inicio. */
    public static void refreshAll(Context context) {
        render(context, AppWidgetManager.getInstance(context), ids(context), NO_TOUCH);
    }

    /** Los widgets de esta app que están en la pantalla de inicio. */
    static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, RiegoWidget.class));
    }

    /** `touch`: el número del toque al que reacciona la mascota, o NO_TOUCH. */
    private static void render(Context context, AppWidgetManager manager, int[] ids, int touch) {
        if (ids.length == 0) return;
        WidgetFrames.Frame frame = WidgetFrames.forToday(context);
        for (int id : ids) manager.updateAppWidget(id, viewsFor(context, manager.getAppWidgetOptions(id), frame, touch));
    }

    /** Android 12+: una versión para cada tamaño en que se puede ver el widget (vertical y horizontal). */
    private static RemoteViews viewsFor(Context context, Bundle options, WidgetFrames.Frame frame, int touch) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ArrayList<SizeF> sizes = sizesOf(options);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> bySize = new HashMap<>();
                for (SizeF size : sizes) bySize.put(size, build(context, frame, size.getWidth(), size.getHeight(), touch));
                return new RemoteViews(bySize);
            }
        }
        // Tamaño en vertical: ancho mínimo y alto máximo (en dp).
        float width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        float height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return build(context, frame, width, height, touch);
    }

    @SuppressWarnings("deprecation")
    private static ArrayList<SizeF> sizesOf(Bundle options) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF.class);
        }
        return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
    }

    /** La tarjeta para un tamaño (dp; 0 si no se conoce). */
    private static RemoteViews build(Context context, WidgetFrames.Frame frame, float widthDp, float heightDp, int touch) {
        boolean wide = widthDp > 0 && heightDp > 0 && widthDp >= heightDp * WIDE_RATIO;
        RemoteViews views = new RemoteViews(context.getPackageName(), wide ? R.layout.widget_riego_wide : R.layout.widget_riego);
        scene(views, frame.tone);
        views.setImageViewResource(R.id.widget_icon, icon(frame.icon));
        views.setTextViewText(R.id.widget_value, frame.value);
        views.setTextViewText(R.id.widget_unit, frame.unit);
        views.setViewVisibility(R.id.widget_unit, frame.unit.isEmpty() ? View.GONE : View.VISIBLE);
        boolean reacts = touch >= 0 && frame.touch.length > 0;
        views.setTextViewText(R.id.widget_phrase, reacts ? frame.touch[touch % frame.touch.length] : frame.phrase);
        boolean phrase = !frame.phrase.isEmpty() && (wide || heightDp <= 0 || heightDp >= PHRASE_MIN_DP);
        views.setViewVisibility(R.id.widget_phrase, phrase ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_icon, widthDp > 0 && widthDp < ICON_MIN_DP ? View.GONE : View.VISIBLE);
        views.setImageViewResource(R.id.widget_mascot, mascot(frame.mascot));
        views.setOnClickPendingIntent(android.R.id.background, openApp(context));

        // El agua del suelo, si se conoce y la tarjeta no es muy baja (ahí manda el número).
        boolean soil = frame.soil >= 0 && (heightDp <= 0 || heightDp >= SOIL_MIN_DP);
        views.setViewVisibility(R.id.widget_soil, soil ? View.VISIBLE : View.GONE);
        String soilText = context.getString(R.string.widget_soil, Math.max(0, frame.soil));
        views.setContentDescription(android.R.id.background, soil ? frame.label + " " + soilText + "." : frame.label);
        if (soil) {
            views.setTextViewText(R.id.widget_soil_text, soilText);
            views.setProgressBar(R.id.widget_moisture, 100, frame.soil, false);
        }

        if (heightDp > 0) {
            // Más alto, número más grande; y (Android 12+) la mascota ocupa lo que deja libre el texto.
            float valueSp = heightDp >= 220 ? 48 : heightDp >= 160 ? 40 : 32;
            views.setTextViewTextSize(R.id.widget_value, TypedValue.COMPLEX_UNIT_SP, valueSp);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                float gardenDp = heightDp - (soil ? SOIL_DP : 0);
                float mascotDp;
                if (wide) {
                    mascotDp = Math.min(gardenDp * 0.72f, widthDp * 0.34f);
                    // El texto llega hasta donde empieza la mascota.
                    float density = context.getResources().getDisplayMetrics().density;
                    int end = Math.round((Math.max(56, mascotDp) * MASCOT_W / MASCOT_H + 14) * density);
                    views.setViewPadding(R.id.widget_text, Math.round(18 * density), Math.round(9 * density), end, 0);
                } else {
                    int lines = !phrase ? 0 : phraseWidthDp(context, frame.phrase) > widthDp - 20 ? 2 : 1;
                    float fontScale = context.getResources().getConfiguration().fontScale;
                    float textDp = (valueSp * 1.18f + lines * 17) * fontScale + 6;
                    mascotDp = Math.min(gardenDp - textDp - 4, widthDp * 0.72f);
                }
                // Una unidad del dibujo, en dp: lo que se ve en reposo mide MASCOT_H y arriba queda el espacio para saltar.
                float unit = Math.max(56, Math.min(200, mascotDp)) / MASCOT_H;
                views.setViewLayoutHeight(R.id.widget_mascot, unit * WidgetMotion.VIEW_H, TypedValue.COMPLEX_UNIT_DIP);
                if (wide) {
                    // El lienzo trae aire a los lados: se descuenta del margen de la orilla.
                    float margin = Math.max(0, 14 - unit * (WidgetMotion.VIEW_W - MASCOT_W) / 2);
                    for (int id : new int[] { R.id.widget_mascot, R.id.widget_live_mascot }) {
                        views.setViewLayoutMargin(id, RemoteViews.MARGIN_END, margin, TypedValue.COMPLEX_UNIT_DIP);
                    }
                }
                if (WidgetMotion.allowed(context)) {
                    WidgetMotion.animate(context, views, frame, reacts ? touch : NO_TOUCH, widthDp, unit);
                } else {
                    WidgetMotion.still(views);
                }
                views.setViewLayoutHeight(R.id.widget_land, Math.max(40, gardenDp * 0.37f), TypedValue.COMPLEX_UNIT_DIP);
            }
        }
        return views;
    }

    /** Ancho de la frase en una línea (la letra de WidgetPhrase en widget.xml). */
    private static float phraseWidthDp(Context context, String phrase) {
        DisplayMetrics metrics = context.getResources().getDisplayMetrics();
        TextPaint paint = new TextPaint();
        paint.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        paint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 14, metrics));
        return paint.measureText(phrase) / metrics.density;
    }

    static PendingIntent openApp(Context context) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** El paisaje del color del día. */
    private static void scene(RemoteViews views, String tone) {
        switch (tone) {
            case "water":
                paint(views, R.drawable.widget_bg_water, R.drawable.widget_sky_water, R.drawable.widget_land_water, R.drawable.widget_back_water, R.drawable.widget_front_water, R.drawable.widget_soil_water);
                break;
            case "soon":
                paint(views, R.drawable.widget_bg_soon, R.drawable.widget_sky_soon, R.drawable.widget_land_soon, R.drawable.widget_back_soon, R.drawable.widget_front_soon, R.drawable.widget_soil_soon);
                break;
            case "rain":
                paint(views, R.drawable.widget_bg_rain, R.drawable.widget_sky_rain, R.drawable.widget_land_rain, R.drawable.widget_back_rain, R.drawable.widget_front_rain, R.drawable.widget_soil_rain);
                break;
            case "idle":
                paint(views, R.drawable.widget_bg_idle, R.drawable.widget_sky_idle, R.drawable.widget_land_idle, R.drawable.widget_back_idle, R.drawable.widget_front_idle, R.drawable.widget_soil_idle);
                break;
            default:
                paint(views, R.drawable.widget_bg_ok, R.drawable.widget_sky_ok, R.drawable.widget_land_ok, R.drawable.widget_back_ok, R.drawable.widget_front_ok, R.drawable.widget_soil_ok);
        }
    }

    private static void paint(RemoteViews views, int sky, int skyArt, int land, int back, int front, int soil) {
        views.setInt(android.R.id.background, "setBackgroundResource", sky);
        views.setImageViewResource(R.id.widget_sky, skyArt);
        views.setImageViewResource(R.id.widget_land, land);
        views.setImageViewResource(R.id.widget_back, back);
        views.setImageViewResource(R.id.widget_front, front);
        views.setImageViewResource(R.id.widget_soil_art, soil);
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
