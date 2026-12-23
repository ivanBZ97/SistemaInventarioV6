package cl.riego.inteligente.widget;

import android.content.Context;
import android.content.SharedPreferences;
import cl.riego.inteligente.R;
import cl.riego.inteligente.RiegoApplication;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Iterator;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Lo que muestra el widget: lo calculan la app y el worker en segundo plano con el mismo motor (src/app/core/widget.ts)
 * y lo dejan aquí como JSON. El widget usa lo más nuevo de los dos y, de eso, el cuadro de hoy.
 */
final class WidgetFrames {

    /** Donde la app deja su versión (plugin RiegoWidget). */
    static final String APP_PREFS = "riego_widget";
    /** Clave en ambos almacenes (RUNNER_KV.widget en runner-protocol.ts). */
    static final String KEY = "widget";
    /** Versión del formato (WIDGET_DATA_VERSION en widget.ts): otras se ignoran. */
    static final int VERSION = 1;

    /** Cuándo es de noche, en horas locales con fracción (NIGHT_FROM y DAWN_FROM en sky-theme.ts). */
    static final float NIGHT_FROM = 21f;
    static final float NIGHT_TO = 6.5f;

    private WidgetFrames() {}

    /** Un cuadro: fondo, icono, número con su unidad, frase del pasto, su ánimo, el texto para el lector y el agua del suelo. */
    static final class Frame {

        final String tone;
        final String icon;
        final String value;
        final String unit;
        final String phrase;
        final String mascot;
        final String label;
        /** Agua que queda en el suelo (%), o -1 si no se sabe. */
        final int soil;
        /** Lo que responde el pasto al tocarlo; vacío si un toque abre la app. */
        final String[] touch;
        /** Color del perrito, o null si no hay; y lo que contesta al tocarlo (vacío: un toque abre la app). */
        String dog;
        String[] dogTouch = new String[0];
        /** Triste: el pasto tiene sed. */
        boolean dogSad;
        /** Lo que hace falta para empezar a regar desde el widget (WidgetStart en widget.ts), o null. */
        JSONObject start;
        /** Riego en curso o en pausa: lo que falta va en vez del número. */
        WidgetTimer timer;

        Frame(String tone, String icon, String value, String unit, String phrase, String mascot, String label, int soil, String[] touch) {
            this.tone = tone;
            this.icon = icon;
            this.value = value;
            this.unit = unit;
            this.phrase = phrase;
            this.mascot = mascot;
            this.label = label;
            this.soil = soil;
            this.touch = touch;
        }

        static Frame from(JSONObject o) {
            Frame frame = new Frame(
                o.optString("tone", "idle"),
                o.optString("icon", "moon"),
                o.optString("value", ""),
                o.optString("unit", ""),
                o.optString("phrase", ""),
                o.optString("mascot", "sleep"),
                o.optString("label", ""),
                o.optInt("soil", -1),
                strings(o.optJSONArray("touch"))
            );
            frame.start = o.optJSONObject("start");
            JSONObject dog = o.optJSONObject("dog");
            if (dog != null) {
                frame.dog = dog.optString("coat");
                frame.dogSad = dog.optBoolean("sad");
                frame.dogTouch = strings(dog.optJSONArray("touch"));
            }
            return frame;
        }

        private static String[] strings(JSONArray list) {
            String[] out = new String[list == null ? 0 : list.length()];
            for (int i = 0; i < out.length; i++) out[i] = list.optString(i);
            return out;
        }
    }

    /** Guarda lo que envía la app. */
    static void saveFromApp(Context context, String json) {
        context.getSharedPreferences(APP_PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply();
    }

    /** Lo que se ve ahora: el riego en curso (o recién terminado) o, si no hay, el cuadro de hoy. */
    static Frame now(Context context) {
        WidgetTimer timer = WidgetTimer.read(context);
        JSONObject data = data(context);
        JSONObject frames = data == null ? null : data.optJSONObject("timer");
        if (timer == null || frames == null) return today(context);
        switch (timer.state(WidgetTimer.now())) {
            case RUNNING:
                return timed(frames.optJSONObject("running"), timer);
            case PAUSED:
                return timed(frames.optJSONObject("paused"), timer);
            case DONE:
                // Hasta que haya datos nuevos, que ya lo cuentan.
                long end = timer.endsAt();
                if (data.optLong("at") <= end && day(new Date(end)).equals(day(new Date(WidgetTimer.now())))) return Frame.from(frames.optJSONObject("done"));
                return today(context);
            default:
                return today(context);
        }
    }

    private static Frame timed(JSONObject json, WidgetTimer timer) {
        Frame frame = Frame.from(json);
        frame.timer = timer;
        return frame;
    }

    /** El cuadro de hoy; si los datos son de días atrás, el de reserva (el pasto dormido pide abrir la app). */
    static Frame today(Context context) {
        JSONObject data = data(context);
        if (data == null) return firstRun(context);
        String today = day(new Date(WidgetTimer.now()));
        JSONArray frames = data.optJSONArray("frames");
        if (frames != null) {
            for (int i = 0; i < frames.length(); i++) {
                JSONObject frame = frames.optJSONObject(i);
                if (frame != null && today.equals(frame.optString("date"))) return Frame.from(night() ? nightly(frame) : frame);
            }
        }
        JSONObject idle = data.optJSONObject("idle");
        return idle != null ? Frame.from(idle) : firstRun(context);
    }

    private static boolean night() {
        Calendar now = Calendar.getInstance();
        now.setTimeInMillis(WidgetTimer.now());
        float hour = now.get(Calendar.HOUR_OF_DAY) + now.get(Calendar.MINUTE) / 60f;
        return hour >= NIGHT_FROM || hour < NIGHT_TO;
    }

    /** El cuadro con lo que cambia de noche (WidgetFrame.night en widget.ts) puesto encima. */
    private static JSONObject nightly(JSONObject frame) {
        JSONObject night = frame.optJSONObject("night");
        if (night == null) return frame;
        try {
            JSONObject merged = new JSONObject(frame.toString());
            for (Iterator<String> keys = night.keys(); keys.hasNext(); ) {
                String key = keys.next();
                merged.put(key, night.get(key));
            }
            return merged;
        } catch (JSONException e) {
            return frame;
        }
    }

    private static String day(Date date) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(date);
    }

    private static JSONObject data(Context context) {
        return newest(read(context, APP_PREFS), read(context, RiegoApplication.RUNNER_PREFS));
    }

    /** Antes de que la app calcule por primera vez. */
    private static Frame firstRun(Context context) {
        return new Frame(
            "idle",
            "moon",
            "Zzz",
            "",
            context.getString(R.string.widget_idle_phrase),
            "sleep",
            context.getString(R.string.widget_idle_label),
            -1,
            new String[0]
        );
    }

    private static JSONObject read(Context context, String name) {
        SharedPreferences prefs = context.getSharedPreferences(name, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY, null);
        if (raw == null) return null;
        try {
            JSONObject data = new JSONObject(raw);
            return data.optInt("v") == VERSION ? data : null;
        } catch (JSONException e) {
            return null;
        }
    }

    private static JSONObject newest(JSONObject a, JSONObject b) {
        if (a == null) return b;
        if (b == null) return a;
        return b.optLong("at") > a.optLong("at") ? b : a;
    }
}
