package cl.riego.inteligente.widget;

import android.content.Context;
import android.content.SharedPreferences;
import cl.riego.inteligente.R;
import java.text.SimpleDateFormat;
import java.util.Date;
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
    /** Almacén del worker (CapacitorKV): se llama como la etiqueta del BackgroundRunner en capacitor.config.ts. */
    static final String RUNNER_PREFS = "cl.riego.inteligente.check";
    /** Clave en ambos almacenes (RUNNER_KV.widget en runner-protocol.ts). */
    static final String KEY = "widget";
    /** Versión del formato (WIDGET_DATA_VERSION en widget.ts): otras se ignoran. */
    static final int VERSION = 1;

    private WidgetFrames() {}

    /** Un cuadro: fondo, icono, número con su unidad, frase del pasto, su ánimo y el texto para el lector de pantalla. */
    static final class Frame {

        final String tone;
        final String icon;
        final String value;
        final String unit;
        final String phrase;
        final String mascot;
        final String label;

        Frame(String tone, String icon, String value, String unit, String phrase, String mascot, String label) {
            this.tone = tone;
            this.icon = icon;
            this.value = value;
            this.unit = unit;
            this.phrase = phrase;
            this.mascot = mascot;
            this.label = label;
        }

        static Frame from(JSONObject o) {
            return new Frame(
                o.optString("tone", "idle"),
                o.optString("icon", "moon"),
                o.optString("value", ""),
                o.optString("unit", ""),
                o.optString("phrase", ""),
                o.optString("mascot", "sleep"),
                o.optString("label", "")
            );
        }
    }

    /** Guarda lo que envía la app. */
    static void saveFromApp(Context context, String json) {
        context.getSharedPreferences(APP_PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply();
    }

    /** El cuadro de hoy; si los datos son de días atrás, el de reserva (el pasto dormido pide abrir la app). */
    static Frame forToday(Context context) {
        JSONObject data = newest(read(context, APP_PREFS), read(context, RUNNER_PREFS));
        if (data == null) return firstRun(context);
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        JSONArray frames = data.optJSONArray("frames");
        if (frames != null) {
            for (int i = 0; i < frames.length(); i++) {
                JSONObject frame = frames.optJSONObject(i);
                if (frame != null && today.equals(frame.optString("date"))) return Frame.from(frame);
            }
        }
        JSONObject idle = data.optJSONObject("idle");
        return idle != null ? Frame.from(idle) : firstRun(context);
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
            context.getString(R.string.widget_idle_label)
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
