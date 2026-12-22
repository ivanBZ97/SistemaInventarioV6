package cl.riego.inteligente.alerts;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationManagerCompat;
import com.capacitorjs.plugins.localnotifications.LocalNotification;
import com.capacitorjs.plugins.localnotifications.LocalNotificationManager;
import com.capacitorjs.plugins.localnotifications.LocalNotificationSchedule;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher;
import com.getcapacitor.CapConfig;
import com.getcapacitor.JSObject;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Programa los avisos que calcula el worker en segundo plano (runner/background.ts). El worker no puede hacerlo bien por
 * su cuenta (su `CapacitorNotifications` toma la hora como UTC y no maneja canales ni botones), así que deja el plan en
 * su almacén y aquí se convierte en los mismos avisos que programa la app con @capacitor/local-notifications: con sus
 * mismos ids, unos reemplazan a los otros, y también sobreviven a un reinicio del teléfono.
 */
public final class RiegoAlerts {

    /** Clave del plan en el almacén del worker (RUNNER_KV.alerts en runner-protocol.ts). */
    public static final String RUNNER_KEY = "alerts";

    private static final String TAG = "RiegoAlerts";
    /** Canal del aviso de la mañana (CHANNEL.morning en alerts.ts): existe desde la primera versión de la app. */
    private static final String MAIN_CHANNEL = "riego-matutino";

    private RiegoAlerts() {}

    /** Aplica un plan (JSON de RunnerAlerts): quita los avisos que ya no corresponden y programa los demás. */
    public static void apply(Context context, String plan) {
        if (plan == null) return;
        try {
            JSONObject data = new JSONObject(plan);
            JSONArray cancel = data.getJSONArray("cancel");
            for (int i = 0; i < cancel.length(); i++) cancel(context, cancel.getInt(i));

            JSONArray notifications = data.getJSONArray("notifications");
            List<LocalNotification> list = new ArrayList<>();
            for (int i = 0; i < notifications.length(); i++) list.add(build(context, notifications.getJSONObject(i)));
            if (list.isEmpty()) return;
            NotificationStorage storage = new NotificationStorage(context);
            LocalNotificationManager manager = new LocalNotificationManager(storage, null, context, CapConfig.loadDefault(context));
            // Devuelve null si el usuario desactivó las notificaciones. Guardados, se reprograman al reiniciar el teléfono.
            if (manager.schedule(null, list) != null) storage.appendNotifications(list);
        } catch (Exception e) {
            // Un error aquí no debe cerrar la app: quedan los avisos que ya había.
            Log.e(TAG, "No se pudieron programar los avisos del worker", e);
        }
    }

    /** El aviso tal como lo describe la app (NotificationService.reschedule). */
    private static LocalNotification build(Context context, JSONObject n) throws JSONException, ParseException {
        SimpleDateFormat iso = new SimpleDateFormat(LocalNotificationSchedule.JS_DATE_FORMAT, Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        JSObject schedule = new JSObject();
        schedule.put("at", iso.format(new Date(n.getLong("at"))));
        schedule.put("allowWhileIdle", true);

        JSObject o = new JSObject();
        o.put("id", n.getInt("id"));
        o.put("title", n.getString("title"));
        o.put("body", n.getString("body"));
        o.put("largeBody", n.getString("body"));
        o.put("channelId", channel(context, n.getString("channelId")));
        if (!n.isNull("actionTypeId")) o.put("actionTypeId", n.getString("actionTypeId"));
        o.put("extra", n.getJSONObject("extra"));
        o.put("schedule", schedule);
        return LocalNotification.Companion.buildNotificationFromJSObject(o);
    }

    /** Los canales los crea la app al abrirse: recién actualizada puede faltar alguno, y sin canal no se mostraría. */
    private static String channel(Context context, String id) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return id;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        return manager.getNotificationChannel(id) != null ? id : MAIN_CHANNEL;
    }

    /** Quita un aviso, esté programado o en pantalla. */
    private static void cancel(Context context, int id) {
        cancelAlarm(context, id, TimedNotificationPublisher.class);
        // Los de versiones anteriores los programaba el propio worker.
        cancelAlarm(context, id, io.ionic.backgroundrunner.plugin.api.TimedNotificationPublisher.class);
        new NotificationStorage(context).deleteNotification(String.valueOf(id));
        NotificationManagerCompat.from(context).cancel(id);
    }

    private static void cancelAlarm(Context context, int id, Class<? extends BroadcastReceiver> receiver) {
        int flags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
        PendingIntent alarm = PendingIntent.getBroadcast(context, id, new Intent(context, receiver), flags);
        if (alarm == null) return;
        context.getSystemService(AlarmManager.class).cancel(alarm);
        alarm.cancel();
    }
}
