package cl.riego.inteligente.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import cl.riego.inteligente.RiegoApplication;
import cl.riego.inteligente.alerts.RiegoAlerts;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.function.LongSupplier;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * El cronómetro de riego desde el widget: empezar, pausar y seguir sin abrir la app. Es el mismo objeto que guarda la app
 * (WateringTimer en src/app/core/watering-timer.ts), en su mismo almacén: al abrirla, retoma el riego o lo anota si ya
 * terminó. Una copia queda en el almacén del worker para que sus cálculos lo cuenten mientras tanto.
 */
public final class WidgetTimer {

    /** Almacén de la app (@capacitor/preferences) y claves (STORAGE en storage-keys.ts). */
    public static final String APP_PREFS = "CapacitorStorage";
    static final String KEY = "timer";
    static final String KEY_DONE = "timersDone";
    /** Copia para el worker (RUNNER_KV.timers en runner-protocol.ts). */
    static final String RUNNER_KEY = "timers";

    static final String ACTION_START = "cl.riego.inteligente.widget.WATER_START";
    static final String ACTION_PAUSE = "cl.riego.inteligente.widget.WATER_PAUSE";
    static final String ACTION_RESUME = "cl.riego.inteligente.widget.WATER_RESUME";
    static final String ACTION_END = "cl.riego.inteligente.widget.WATER_END";

    /** Los mismos plazos de watering-timer.ts. */
    static final long MIN_LOGGED_MS = 30_000;
    static final long FORGOTTEN_PAUSE_MS = 2 * 3_600_000;
    /** TIMER_ALERT_ID y CHANNEL.timer en alerts.ts; MAX_PARTS en watering-timer.ts. */
    static final int ALERT_ID = 1040;
    static final int MAX_PARTS = 8;
    static final String CHANNEL = "riego-cronometro";

    private static final String TAG = "WidgetTimer";

    enum State {
        RUNNING,
        PAUSED,
        DONE,
        /** En pausa hace rato: se da por terminado con lo que se alcanzó a regar. */
        FORGOTTEN,
    }

    /** La hora (ms); las pruebas ponen la suya. */
    static LongSupplier clock = System::currentTimeMillis;

    static long now() {
        return clock.getAsLong();
    }

    private final JSONObject data;

    private WidgetTimer(JSONObject data) {
        this.data = data;
    }

    /** El riego en curso o recién terminado que la app no ha anotado; null si no hay. */
    static WidgetTimer read(Context context) {
        try {
            String raw = prefs(context).getString(KEY, null);
            return raw == null || "null".equals(raw) ? null : new WidgetTimer(new JSONObject(raw));
        } catch (JSONException e) {
            return null;
        }
    }

    // ───────────── Cuentas (las de watering-timer.ts) ─────────────

    private long targetMs() {
        return Math.round(data.optDouble("targetMin", 0) * 60_000);
    }

    private long elapsedMs(long now) {
        long running = data.isNull("runningSince") ? 0 : Math.max(0, now - data.optLong("runningSince"));
        return Math.min(targetMs(), data.optLong("elapsedMs") + running);
    }

    long leftMs(long now) {
        return targetMs() - elapsedMs(now);
    }

    /** Cuándo termina; en pausa, cuando se pausó. */
    long endsAt() {
        return data.isNull("runningSince") ? data.optLong("pausedAt") : data.optLong("runningSince") + targetMs() - data.optLong("elapsedMs");
    }

    State state(long now) {
        if (leftMs(now) <= 0) return State.DONE;
        if (!data.isNull("runningSince")) return State.RUNNING;
        return now - data.optLong("pausedAt") >= FORGOTTEN_PAUSE_MS ? State.FORGOTTEN : State.PAUSED;
    }

    // ───────────── Los botones ─────────────

    /** Un toque en el botón del widget (o la alarma del final). false si la acción es de otro. */
    static boolean handle(Context context, String action) {
        try {
            long now = now();
            WidgetTimer timer = read(context);
            State state = timer == null ? null : timer.state(now);
            if (ACTION_START.equals(action)) {
                if (state != State.RUNNING && state != State.PAUSED) start(context, timer, now);
            } else if (ACTION_PAUSE.equals(action)) {
                if (state == State.RUNNING) timer.pause(context, now);
            } else if (ACTION_RESUME.equals(action)) {
                if (state == State.PAUSED) timer.resume(context, now);
            } else if (!ACTION_END.equals(action)) {
                return false;
            }
        } catch (JSONException e) {
            Log.e(TAG, "No se pudo usar el cronómetro", e);
        }
        // Si no cambió nada (un botón que ya no correspondía, el final del riego), igual se pone al día lo que se ve.
        RiegoWidget.refreshAll(context);
        return true;
    }

    private static void start(Context context, WidgetTimer previous, long now) throws JSONException {
        JSONObject start = WidgetFrames.today(context).start;
        if (start == null) return;
        JSONObject data = new JSONObject(start.getJSONObject("timer").toString());
        data.put("startedAt", now).put("runningSince", now);
        // Uno anterior que la app no alcanzó a anotar espera en la lista.
        JSONArray done = done(context);
        if (previous != null && previous.elapsedMs(now) >= MIN_LOGGED_MS) done.put(previous.data);
        prefs(context).edit().putString(KEY_DONE, done.toString()).putString(KEY, data.toString()).apply();
        new WidgetTimer(data).alert(context, now, start.optJSONArray("cancel"));
    }

    private void pause(Context context, long now) throws JSONException {
        long elapsed = elapsedMs(now);
        // Recién empezado fue un toque por error: queda cancelado (una pausa muy antigua, que no alcanza a anotarse).
        data.put("elapsedMs", elapsed).put("runningSince", JSONObject.NULL).put("pausedAt", elapsed < MIN_LOGGED_MS ? 0 : now);
        save(context, now);
    }

    private void resume(Context context, long now) throws JSONException {
        data.put("runningSince", now).remove("pausedAt");
        save(context, now);
    }

    private void save(Context context, long now) throws JSONException {
        prefs(context).edit().putString(KEY, data.toString()).apply();
        alert(context, now, null);
    }

    /** Programa los avisos que faltan (cambio de parte y fin), como NotificationService.setWateringAlerts. */
    private void alert(Context context, long now, JSONArray alsoCancel) throws JSONException {
        JSONArray cancel = alsoCancel == null ? new JSONArray() : new JSONArray(alsoCancel.toString());
        for (int part = 0; part <= MAX_PARTS; part++) cancel.put(ALERT_ID + part);
        JSONArray notifications = new JSONArray();
        JSONArray alerts = data.optJSONArray("alerts");
        for (int i = 0; alerts != null && !data.isNull("runningSince") && i < alerts.length(); i++) {
            JSONObject alert = alerts.getJSONObject(i);
            long at = data.getLong("runningSince") + Math.round(alert.getDouble("afterMs")) - data.optLong("elapsedMs");
            if (at <= now) continue;
            notifications.put(
                new JSONObject()
                    .put("id", ALERT_ID + alert.optInt("part", 0))
                    .put("title", alert.getString("title"))
                    .put("body", alert.getString("body"))
                    .put("channelId", CHANNEL)
                    .put("at", at)
                    .put("actionTypeId", JSONObject.NULL)
                    .put("extra", new JSONObject())
            );
        }
        RiegoAlerts.apply(context, new JSONObject().put("cancel", cancel).put("notifications", notifications).toString());
    }

    // ───────────── Al cambiar, desde el widget o desde la app ─────────────

    /** Cambió el cronómetro guardado: el worker recibe su copia, el widget se redibuja y se programa el del final. */
    public static void changed(Context context, String key) {
        if (!KEY.equals(key) && !KEY_DONE.equals(key)) return;
        WidgetTimer timer = read(context);
        JSONArray timers = done(context);
        if (timer != null) timers.put(timer.data);
        context
            .getSharedPreferences(RiegoApplication.RUNNER_PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(RUNNER_KEY, timers.toString())
            .apply();

        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent end = intent(context, ACTION_END);
        alarms.cancel(end);
        long now = now();
        if (timer != null && timer.state(now) == State.RUNNING && RiegoWidget.ids(context).length > 0) {
            boolean exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms();
            if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, timer.endsAt(), end);
            else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, timer.endsAt(), end);
        }
        RiegoWidget.refreshAll(context);
    }

    static PendingIntent intent(Context context, String action) {
        Intent intent = new Intent(context, RiegoWidget.class).setAction(action).addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        return PendingIntent.getBroadcast(context, 2, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** "07:41". */
    static String time(long at) {
        return new SimpleDateFormat("HH:mm", Locale.US).format(new Date(at));
    }

    private static JSONArray done(Context context) {
        try {
            return new JSONArray(prefs(context).getString(KEY_DONE, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(APP_PREFS, Context.MODE_PRIVATE);
    }
}
