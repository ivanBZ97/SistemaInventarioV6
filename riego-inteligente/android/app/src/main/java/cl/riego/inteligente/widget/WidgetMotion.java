package cl.riego.inteligente.widget;

import android.animation.ValueAnimator;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.PowerManager;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import androidx.annotation.RequiresApi;
import cl.riego.inteligente.R;

/**
 * El movimiento del widget. La pantalla de inicio no corre código de la app, así que se le entregan vistas que se mueven
 * solas (res/layout/widget_live_*, generadas por src/app/ui/mascot/widget-motion.ts) y tapan a las fijas. Android las
 * pausa cuando la pantalla de inicio no se ve.
 */
final class WidgetMotion {

    /** Tocaron a la mascota. */
    static final String ACTION_TOUCH = "cl.riego.inteligente.widget.TOUCH";

    /** Una vuelta completa de los vaivenes (LOOP_MS en widget-motion.ts): ahí se puede redibujar sin que salte. */
    static final long LOOP_MS = 4800;

    /** El lienzo de la mascota (MASCOT_VIEW en android-art.ts): con espacio para saltar. */
    static final float VIEW_W = 236;
    static final float VIEW_H = 218;

    /** El pasto de adelante (FRONT_BOX en widget-scene.ts), en dp. */
    private static final float GRASS_W = 340;
    private static final float GRASS_H = 20;

    private WidgetMotion() {}

    /** Quieto si el teléfono ahorra batería o si se quitaron las animaciones en Accesibilidad. */
    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !ValueAnimator.areAnimatorsEnabled()) return false;
        PowerManager power = context.getSystemService(PowerManager.class);
        return power == null || !power.isPowerSaveMode();
    }

    /** Cambia los dibujos fijos por los que se mueven. `unit`: dp por unidad del dibujo de la mascota. */
    @RequiresApi(Build.VERSION_CODES.S)
    static void animate(Context context, RemoteViews views, WidgetFrames.Frame frame, int touch, float widthDp, float unit) {
        String name = context.getPackageName();
        // Mientras se riega cae agua sobre el pasto.
        boolean watering = frame.timer != null && frame.timer.state(WidgetTimer.now()) == WidgetTimer.State.RUNNING;
        int sky = watering ? R.layout.widget_live_sky_watering : sky(frame.tone);
        int grass = watering ? R.layout.widget_live_front_watering : front(frame.tone);
        put(views, R.id.widget_live_sky, R.id.widget_sky, new RemoteViews(name, sky), sky);

        RemoteViews front = new RemoteViews(name, grass);
        // El dibujo se ajusta al alto y sobra ancho: así cubre la tarjeta y no deja una rendija sobre la tierra.
        float zoom = Math.max(1, widthDp / GRASS_W) * 1.01f;
        front.setViewLayoutWidth(R.id.widget_grass, GRASS_W * zoom * 1.03f, TypedValue.COMPLEX_UNIT_DIP);
        front.setViewLayoutHeight(R.id.widget_grass, GRASS_H * zoom, TypedValue.COMPLEX_UNIT_DIP);
        put(views, R.id.widget_live_front, R.id.widget_front, front, grass);

        // La reacción parte de cero en cada toque: lleva un identificador propio.
        boolean reacts = touch >= 0;
        int layout = reacts ? reaction(frame.mascot, touch % 2 == 0) : mascot(frame.mascot);
        RemoteViews mascot = new RemoteViews(name, layout);
        mascot.setViewLayoutWidth(R.id.widget_mascot_live, unit * VIEW_W, TypedValue.COMPLEX_UNIT_DIP);
        mascot.setViewLayoutHeight(R.id.widget_mascot_live, unit * VIEW_H, TypedValue.COMPLEX_UNIT_DIP);
        put(views, R.id.widget_live_mascot, R.id.widget_mascot, mascot, reacts ? touch + 1 : layout);
        // Dormida no juega: un toque abre la app (hay que decirlo, porque la vista conserva lo de antes).
        PendingIntent tap = frame.touch.length > 0 ? touchIntent(context) : RiegoWidget.openApp(context);
        views.setOnClickPendingIntent(R.id.widget_live_mascot, tap);
    }

    /** Vuelve a los dibujos fijos: la pantalla de inicio reutiliza las vistas y pueden venir de un cuadro animado. */
    static void still(RemoteViews views) {
        for (int still : new int[] { R.id.widget_sky, R.id.widget_mascot, R.id.widget_front }) views.setViewVisibility(still, View.VISIBLE);
        for (int box : new int[] { R.id.widget_live_sky, R.id.widget_live_mascot, R.id.widget_live_front }) {
            views.removeAllViews(box);
            views.setViewVisibility(box, View.GONE);
        }
    }

    /** `id` estable: si la vista ya está puesta, la pantalla de inicio la conserva y su animación sigue sin cortes. */
    @RequiresApi(Build.VERSION_CODES.S)
    private static void put(RemoteViews views, int box, int still, RemoteViews live, int id) {
        views.setViewVisibility(still, View.GONE);
        views.setViewVisibility(box, View.VISIBLE);
        views.removeAllViews(box);
        views.addStableView(box, live, id);
    }

    private static PendingIntent touchIntent(Context context) {
        Intent intent = new Intent(context, RiegoWidget.class).setAction(ACTION_TOUCH).addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        return PendingIntent.getBroadcast(context, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int sky(String tone) {
        switch (tone) {
            case "water":
                return R.layout.widget_live_sky_water;
            case "soon":
                return R.layout.widget_live_sky_soon;
            case "rain":
                return R.layout.widget_live_sky_rain;
            case "idle":
                return R.layout.widget_live_sky_idle;
            default:
                return R.layout.widget_live_sky_ok;
        }
    }

    private static int front(String tone) {
        switch (tone) {
            case "water":
                return R.layout.widget_live_front_water;
            case "soon":
                return R.layout.widget_live_front_soon;
            case "rain":
                return R.layout.widget_live_front_rain;
            case "idle":
                return R.layout.widget_live_front_idle;
            default:
                return R.layout.widget_live_front_ok;
        }
    }

    private static int mascot(String mood) {
        switch (mood) {
            case "happy":
                return R.layout.widget_live_happy;
            case "thirsty":
                return R.layout.widget_live_thirsty;
            case "wilted":
                return R.layout.widget_live_wilted;
            case "sleep":
                return R.layout.widget_live_sleep;
            default:
                return R.layout.widget_live_content;
        }
    }

    /** Un toque salta, el siguiente son cosquillas. */
    private static int reaction(String mood, boolean jump) {
        switch (mood) {
            case "happy":
                return jump ? R.layout.widget_live_happy_jump : R.layout.widget_live_happy_wiggle;
            case "thirsty":
                return jump ? R.layout.widget_live_thirsty_jump : R.layout.widget_live_thirsty_wiggle;
            case "wilted":
                return jump ? R.layout.widget_live_wilted_jump : R.layout.widget_live_wilted_wiggle;
            default:
                return jump ? R.layout.widget_live_content_jump : R.layout.widget_live_content_wiggle;
        }
    }
}
