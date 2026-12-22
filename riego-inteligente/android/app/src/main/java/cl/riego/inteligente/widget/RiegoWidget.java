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
import android.os.SystemClock;
import android.text.TextPaint;
import android.util.DisplayMetrics;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import androidx.annotation.RequiresApi;
import cl.riego.inteligente.MainActivity;
import cl.riego.inteligente.R;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Widget de la pantalla de inicio: el jardín de la app en chico, con el número grande y la frase del pasto sobre el cielo,
 * la mascota entre las hojas y el agua que queda en la tierra. Si toca regar, un botón empieza el cronómetro (WidgetTimer). Se redibuja cuando la app o el worker dejan datos nuevos y, además, cada 30 min (así cambia
 * de día aunque nadie lo actualice). Un toque abre la app; tocar a la mascota o al perrito los hace saltar (WidgetMotion).
 */
public class RiegoWidget extends AppWidgetProvider {

    /** Clave de sus datos en el almacén del worker (RUNNER_KV.widget en runner-protocol.ts). */
    public static final String RUNNER_KEY = WidgetFrames.KEY;

    /** Más ancho que esto (respecto del alto): el pasto va a la derecha y el texto a la izquierda. */
    private static final float WIDE_RATIO = 1.6f;

    /** Alto de la franja de tierra (widget_soil_height) y desde qué alto del widget se muestra. */
    private static final float SOIL_DP = 27;
    private static final float SOIL_MIN_DP = 160;
    /** Con el botón de regar, la franja es más alta (para el dedo) y, en los anchos, aparece antes. */
    private static final float BUTTON_DP = 44;
    private static final float BUTTON_MIN_WIDE_DP = 140;
    /** Más bajo que esto (y sin ser ancho) no cabe la frase; más angosto, tampoco el icono junto al número. */
    private static final float PHRASE_MIN_DP = 145;
    private static final float ICON_MIN_DP = 130;
    /** Lo que mide la mascota en reposo, en unidades de su dibujo. */
    private static final float MASCOT_W = 208;
    private static final float MASCOT_H = 170;
    /** Lo que mide el perrito de alto, en unidades de su dibujo (con aire para sus saltos), y desde qué ancho de su paseo se ve bien. */
    private static final float DOG_H = 112;
    private static final float DOG_MIN_DP = 96;
    /** Cuánto lado (parte del ancho) se le deja al perrito. */
    private static final float DOG_SIDE = 0.2f;
    static final int NO_TOUCH = -1;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids, NO_TOUCH, NO_TOUCH);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle newOptions) {
        render(context, manager, new int[] { id }, NO_TOUCH, NO_TOUCH);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (WidgetMotion.ACTION_TOUCH.equals(intent.getAction())) touched(context.getApplicationContext(), false);
        else if (WidgetMotion.ACTION_TOUCH_DOG.equals(intent.getAction())) touched(context.getApplicationContext(), true);
        else if (!WidgetTimer.handle(context, String.valueOf(intent.getAction()))) super.onReceive(context, intent);
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Runnable calmDown;
    private static int touches;

    /** Tocaron a la mascota o al perrito: reacciona, contesta y, cuando termina la vuelta de sus vaivenes, sigue como antes. */
    private static void touched(Context context, boolean dog) {
        if (calmDown != null) MAIN.removeCallbacks(calmDown);
        int touch = touches++;
        render(context, AppWidgetManager.getInstance(context), ids(context), dog ? NO_TOUCH : touch, dog ? touch : NO_TOUCH);
        calmDown = () -> {
            calmDown = null;
            refreshAll(context);
        };
        MAIN.postDelayed(calmDown, WidgetMotion.LOOP_MS);
    }

    /** Redibuja todos los widgets puestos en la pantalla de inicio. */
    public static void refreshAll(Context context) {
        render(context, AppWidgetManager.getInstance(context), ids(context), NO_TOUCH, NO_TOUCH);
    }

    /** Los widgets de esta app que están en la pantalla de inicio. */
    static int[] ids(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, RiegoWidget.class));
    }

    /** `touch` y `dogTouch`: el número del toque al que reacciona la mascota o el perrito, o NO_TOUCH. */
    private static void render(Context context, AppWidgetManager manager, int[] ids, int touch, int dogTouch) {
        if (ids.length == 0) return;
        WidgetFrames.Frame frame = WidgetFrames.now(context);
        for (int id : ids) manager.updateAppWidget(id, viewsFor(context, manager.getAppWidgetOptions(id), frame, touch, dogTouch));
    }

    /** Android 12+: una versión para cada tamaño en que se puede ver el widget (vertical y horizontal). */
    private static RemoteViews viewsFor(Context context, Bundle options, WidgetFrames.Frame frame, int touch, int dogTouch) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ArrayList<SizeF> sizes = sizesOf(options);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> bySize = new HashMap<>();
                for (SizeF size : sizes) bySize.put(size, build(context, frame, size.getWidth(), size.getHeight(), touch, dogTouch));
                return new RemoteViews(bySize);
            }
        }
        // Tamaño en vertical: ancho mínimo y alto máximo (en dp).
        float width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        float height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return build(context, frame, width, height, touch, dogTouch);
    }

    @SuppressWarnings("deprecation")
    private static ArrayList<SizeF> sizesOf(Bundle options) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF.class);
        }
        return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
    }

    /** La tarjeta para un tamaño (dp; 0 si no se conoce). */
    private static RemoteViews build(Context context, WidgetFrames.Frame frame, float widthDp, float heightDp, int touch, int dogTouch) {
        boolean wide = widthDp > 0 && heightDp > 0 && widthDp >= heightDp * WIDE_RATIO;
        RemoteViews views = new RemoteViews(context.getPackageName(), wide ? R.layout.widget_riego_wide : R.layout.widget_riego);
        scene(views, frame.tone);
        views.setImageViewResource(R.id.widget_icon, icon(frame.icon));
        clock(views, frame);
        views.setTextViewText(R.id.widget_unit, frame.unit);
        views.setViewVisibility(R.id.widget_unit, frame.unit.isEmpty() ? View.GONE : View.VISIBLE);
        boolean reacts = touch >= 0 && frame.touch.length > 0;
        boolean barks = dogTouch >= 0 && frame.dogTouch.length > 0;
        String says = barks ? frame.dogTouch[dogTouch % frame.dogTouch.length] : reacts ? frame.touch[touch % frame.touch.length] : frame.phrase;
        views.setTextViewText(R.id.widget_phrase, says);
        boolean phrase = !frame.phrase.isEmpty() && (wide || heightDp <= 0 || heightDp >= PHRASE_MIN_DP);
        views.setViewVisibility(R.id.widget_phrase, phrase ? View.VISIBLE : View.GONE);
        views.setImageViewResource(R.id.widget_mascot, mascot(frame.mascot));
        views.setOnClickPendingIntent(android.R.id.background, openApp(context));

        // La franja de tierra: el agua del suelo, si se conoce, y el botón. En las tarjetas muy bajas manda el número.
        String action = heightDp >= (wide ? BUTTON_MIN_WIDE_DP : SOIL_MIN_DP) ? action(frame) : null;
        boolean soil = frame.soil >= 0 && (heightDp <= 0 || heightDp >= SOIL_MIN_DP);
        boolean strip = soil || action != null;
        float stripDp = !strip ? 0 : action != null ? BUTTON_DP : SOIL_DP;
        views.setViewVisibility(R.id.widget_soil, strip ? View.VISIBLE : View.GONE);
        String soilText = context.getString(R.string.widget_soil, Math.max(0, frame.soil));
        views.setContentDescription(android.R.id.background, soil ? frame.label + " " + soilText + "." : frame.label);
        String stripText = soilText;
        if (frame.timer != null) stripText = until(context, frame.timer);
        views.setTextViewText(R.id.widget_soil_text, stripText);
        views.setViewVisibility(R.id.widget_moisture, soil ? View.VISIBLE : View.INVISIBLE);
        views.setProgressBar(R.id.widget_moisture, 100, Math.max(0, frame.soil), false);
        // Angosto: primero se va el icono del botón y, con letra grande, el texto de al lado.
        float free = widthDp - (wide ? 36 : 28) - (action == null ? 0 : textWidthDp(context, label(context, action), 14, true) + 8 + 24);
        boolean text = soil || frame.timer != null;
        float needs = text ? textWidthDp(context, stripText, 13, true) + 8 : 0;
        views.setViewVisibility(R.id.widget_soil_text, text && (action == null || needs <= free) ? View.VISIBLE : View.GONE);
        button(context, views, action, needs + 18 <= free);

        if (heightDp > 0) {
            // Más alto, número más grande; y (Android 12+) la mascota ocupa lo que deja libre el texto.
            float valueSp = heightDp >= 220 ? 48 : heightDp >= 160 ? 40 : 32;
            // El icono va si cabe junto al número (el cronómetro es más largo).
            float unitDp = frame.unit.isEmpty() ? 0 : textWidthDp(context, frame.unit, 17, true) + 3;
            float number = textWidthDp(context, frame.timer != null ? "00:00" : frame.value, valueSp, true) + unitDp;
            boolean icon = widthDp >= ICON_MIN_DP && (wide || number + 34 <= widthDp - 20);
            views.setViewVisibility(R.id.widget_icon, icon ? View.VISIBLE : View.GONE);
            views.setTextViewTextSize(R.id.widget_value, TypedValue.COMPLEX_UNIT_SP, valueSp);
            views.setTextViewTextSize(R.id.widget_clock, TypedValue.COMPLEX_UNIT_SP, valueSp);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                views.setViewLayoutHeight(R.id.widget_soil, action != null ? BUTTON_DP : SOIL_DP, TypedValue.COMPLEX_UNIT_DIP);
                float gardenDp = heightDp - stripDp;
                float mascotDp;
                if (wide) {
                    mascotDp = Math.min(gardenDp * 0.72f, widthDp * 0.34f);
                    // El texto llega hasta donde empieza la mascota.
                    float density = context.getResources().getDisplayMetrics().density;
                    int end = Math.round((Math.max(56, mascotDp) * MASCOT_W / MASCOT_H + 14) * density);
                    views.setViewPadding(R.id.widget_text, Math.round(18 * density), Math.round(9 * density), end, 0);
                } else {
                    int lines = !phrase ? 0 : textWidthDp(context, frame.phrase, 14, false) > widthDp - 20 ? 2 : 1;
                    float fontScale = context.getResources().getConfiguration().fontScale;
                    float textDp = (valueSp * 1.18f + lines * 17) * fontScale + 6;
                    mascotDp = Math.min(gardenDp - textDp - 4, widthDp * 0.72f);
                }
                // Una unidad del dibujo, en dp: lo que se ve en reposo mide MASCOT_H y arriba queda el espacio para saltar.
                float unit = Math.max(56, Math.min(200, mascotDp)) / MASCOT_H;
                // Corrida a la izquierda para dejarle lugar al perrito, tiene que caber entera.
                if (!wide && frame.dog != null) unit = Math.min(unit, widthDp * (1 - DOG_SIDE) / WidgetMotion.VIEW_W);
                views.setViewLayoutHeight(R.id.widget_mascot, unit * WidgetMotion.VIEW_H, TypedValue.COMPLEX_UNIT_DIP);
                if (wide) {
                    // El lienzo trae aire a los lados: se descuenta del margen de la orilla.
                    float margin = Math.max(0, 14 - unit * (WidgetMotion.VIEW_W - MASCOT_W) / 2);
                    for (int id : new int[] { R.id.widget_mascot, R.id.widget_live_mascot }) {
                        views.setViewLayoutMargin(id, RemoteViews.MARGIN_END, margin, TypedValue.COMPLEX_UNIT_DIP);
                    }
                }
                float dogDp = dogLane(context, views, frame, wide, phrase, widthDp, gardenDp, valueSp, unit);
                if (WidgetMotion.allowed(context)) {
                    WidgetMotion.animate(context, views, frame, reacts ? touch : NO_TOUCH, widthDp, unit);
                    WidgetMotion.dog(context, views, frame, barks ? dogTouch : NO_TOUCH, dogDp);
                } else {
                    WidgetMotion.still(views);
                    WidgetMotion.stillDog(views, frame, dogDp);
                }
                views.setViewLayoutHeight(R.id.widget_land, Math.max(40, gardenDp * 0.37f), TypedValue.COMPLEX_UNIT_DIP);
            }
        }
        return views;
    }

    /** Ancho (dp) de la franja por donde pasea el perrito, 0 si no hay o no cabe; y deja lugar para él y para la mascota. */
    @RequiresApi(Build.VERSION_CODES.S)
    private static float dogLane(
        Context context, RemoteViews views, WidgetFrames.Frame frame, boolean wide, boolean phrase, float widthDp, float gardenDp, float valueSp, float unit
    ) {
        // En el ancho pasea bajo el texto, al lado de la mascota; en el otro, por detrás de ella.
        float end = wide ? unit * MASCOT_W + 10 : 0;
        float free = gardenDp - (wide ? (valueSp * 1.18f + (phrase ? 17 : 0)) * context.getResources().getConfiguration().fontScale + 9 : 0);
        float lane = Math.min(widthDp - end, free / DOG_H * WidgetMotion.LANE_W);
        if (frame.dog == null || lane < DOG_MIN_DP) lane = 0;
        // Con el perrito a la derecha, la mascota se corre un poco a la izquierda.
        for (int id : new int[] { R.id.widget_dog, R.id.widget_live_dog }) views.setViewLayoutMargin(id, RemoteViews.MARGIN_END, end, TypedValue.COMPLEX_UNIT_DIP);
        if (!wide) {
            float side = lane == 0 ? 0 : widthDp * DOG_SIDE;
            for (int id : new int[] { R.id.widget_mascot, R.id.widget_live_mascot }) views.setViewLayoutMargin(id, RemoteViews.MARGIN_END, side, TypedValue.COMPLEX_UNIT_DIP);
        }
        return lane;
    }

    /** El número grande o, mientras se riega, lo que falta: corre solo (Chronometer), sin redibujar el widget. */
    private static void clock(RemoteViews views, WidgetFrames.Frame frame) {
        long now = WidgetTimer.now();
        boolean running = frame.timer != null && frame.timer.state(now) == WidgetTimer.State.RUNNING;
        views.setViewVisibility(R.id.widget_clock, running ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_value, running ? View.GONE : View.VISIBLE);
        if (frame.timer == null) {
            views.setTextViewText(R.id.widget_value, frame.value);
        } else {
            long left = frame.timer.leftMs(now);
            long seconds = (left + 999) / 1000;
            views.setTextViewText(R.id.widget_value, String.format(Locale.US, "%02d:%02d", seconds / 60, seconds % 60));
            views.setChronometerCountDown(R.id.widget_clock, true);
            views.setChronometer(R.id.widget_clock, SystemClock.elapsedRealtime() + left, null, running);
        }
        if (!running) views.setChronometer(R.id.widget_clock, SystemClock.elapsedRealtime(), null, false);
    }

    private static String until(Context context, WidgetTimer timer) {
        return timer.state(WidgetTimer.now()) == WidgetTimer.State.PAUSED
            ? context.getString(R.string.widget_paused)
            : context.getString(R.string.widget_until, WidgetTimer.time(timer.endsAt()));
    }

    /** Lo que hace el botón ahora, o null si no va. En Android 11 o anterior la franja no se puede agrandar: sin botón. */
    private static String action(WidgetFrames.Frame frame) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null;
        if (frame.timer == null) return frame.start != null ? WidgetTimer.ACTION_START : null;
        return frame.timer.state(WidgetTimer.now()) == WidgetTimer.State.PAUSED ? WidgetTimer.ACTION_RESUME : WidgetTimer.ACTION_PAUSE;
    }

    private static String label(Context context, String action) {
        int text = R.string.widget_resume;
        if (WidgetTimer.ACTION_START.equals(action)) text = R.string.widget_start;
        else if (WidgetTimer.ACTION_PAUSE.equals(action)) text = R.string.widget_pause;
        return context.getString(text);
    }

    private static void button(Context context, RemoteViews views, String action, boolean icon) {
        views.setViewVisibility(R.id.widget_button, action == null ? View.GONE : View.VISIBLE);
        if (action == null) return;
        int art = WidgetTimer.ACTION_PAUSE.equals(action) ? R.drawable.widget_ic_pause : R.drawable.widget_ic_play;
        views.setTextViewText(R.id.widget_button_text, label(context, action));
        views.setTextViewCompoundDrawablesRelative(R.id.widget_button_text, icon ? art : 0, 0, 0, 0);
        views.setOnClickPendingIntent(R.id.widget_button, WidgetTimer.intent(context, action));
    }

    /** Ancho de un texto en una línea, con las letras de widget.xml. */
    private static float textWidthDp(Context context, String text, float sp, boolean bold) {
        DisplayMetrics metrics = context.getResources().getDisplayMetrics();
        TextPaint paint = new TextPaint();
        paint.setTypeface(bold ? Typeface.create("sans-serif", Typeface.BOLD) : Typeface.create("sans-serif-medium", Typeface.NORMAL));
        paint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, metrics));
        return paint.measureText(text) / metrics.density;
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
