package cl.riego.inteligente.alerts;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Looper;
import android.service.notification.StatusBarNotification;
import cl.riego.inteligente.RiegoApplication;
import com.capacitorjs.plugins.localnotifications.LocalNotificationRestoreReceiver;
import com.capacitorjs.plugins.localnotifications.NotificationAction;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlarmManager;
import org.robolectric.shadows.ShadowAlarmManager.ScheduledAlarm;

/** Los avisos del worker, de punta a punta: lo que deja en su almacén, la alarma de Android y lo que se ve en pantalla. */
@RunWith(RobolectricTestRunner.class)
@Config(application = RiegoApplication.class, sdk = 34)
public class RiegoAlertsTest {

    private static final long HOUR = 3_600_000;
    private static final String BODY = "Déficit acumulado: 9 mm | ETc ayer: 4 mm | Temp máx hoy: 27°C.";

    private Context context;
    private NotificationManager notifications;
    private long at;

    @Before
    public void setUp() {
        // La hora de los avisos es un instante: no depende de la zona del teléfono.
        TimeZone.setDefault(TimeZone.getTimeZone("America/Santiago"));
        ShadowAlarmManager.setCanScheduleExactAlarms(true);
        context = RuntimeEnvironment.getApplication();
        notifications = context.getSystemService(NotificationManager.class);
        createChannel("riego-matutino");
        // Lo que registra la app al abrirse (NotificationService.init).
        NotificationAction[] buttons = {
            new NotificationAction("ya-regue", "✅ Ya regué", false),
            new NotificationAction("posponer", "⏳ Posponer a mañana", false),
        };
        new NotificationStorage(context).writeActionGroup(Map.of("RIEGO_ACTIONS", buttons));
        at = System.currentTimeMillis() + 10 * HOUR;
    }

    @Test
    public void programaElAvisoASuHoraConSuCanalYBotones() throws JSONException {
        worker(new JSONArray(), alert(1015, "riego-matutino", at, true));

        ScheduledAlarm alarm = onlyAlarm();
        assertEquals(at, alarm.getTriggerAtMs());
        assertEquals(AlarmManager.RTC_WAKEUP, alarm.getType());
        assertTrue("suena aunque el teléfono esté en reposo", alarm.isAllowWhileIdle());
        assertNull("todavía no sale", shown(1015));

        fire(alarm);
        Notification n = shown(1015);
        assertEquals("riego-matutino", n.getChannelId());
        assertEquals("💧 Hoy toca regar el pasto (15 min)", n.extras.getString(Notification.EXTRA_TITLE));
        assertEquals(BODY, n.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString());
        assertEquals(2, n.actions.length);
        assertEquals("✅ Ya regué", n.actions[0].title.toString());

        // "Ya regué" le devuelve a la app el día y el agua de ese aviso.
        Intent open = shadowOf(n.actions[0].actionIntent).getSavedIntent();
        assertEquals("ya-regue", open.getStringExtra("LocalNotificationUserAction"));
        JSONObject extra = new JSONObject(open.getStringExtra("LocalNotficationObject")).getJSONObject("extra");
        assertEquals("2026-11-21", extra.getString("date"));
        assertEquals(9, extra.getDouble("mm"), 0);
    }

    @Test
    public void unPlanNuevoReemplazaAlAnteriorSinRepetir() throws JSONException {
        worker(new JSONArray(), alert(1015, "riego-matutino", at, true), alert(1016, "riego-matutino", at + 24 * HOUR, true));
        worker(new JSONArray(List.of(1016)), alert(1015, "riego-matutino", at + HOUR, false));

        ScheduledAlarm alarm = onlyAlarm();
        assertEquals(at + HOUR, alarm.getTriggerAtMs());
        fire(alarm);
        assertNull("sin botones: ese día no toca regar", shown(1015).actions);
        assertEquals(List.of("1015"), new NotificationStorage(context).getSavedNotificationIds());
    }

    @Test
    public void quitaLosAvisosDeVersionesAnteriores() throws JSONException {
        // La versión anterior los programaba desde el worker, con ids fijos y 3 h tarde.
        Intent old = new Intent(context, io.ionic.backgroundrunner.plugin.api.TimedNotificationPublisher.class);
        PendingIntent pending = PendingIntent.getBroadcast(context, 1001, old, PendingIntent.FLAG_MUTABLE);
        context.getSystemService(AlarmManager.class).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
        notifications.notify(1002, new Notification.Builder(context, "riego-matutino").build());

        worker(new JSONArray(List.of(1001, 1002)));
        assertTrue(alarms().isEmpty());
        assertNull(shown(1002));
    }

    @Test
    public void sinSuCanalUsaElDeLaManana() throws JSONException {
        worker(new JSONArray(), alert(1035, "riego-registro", at, true));
        fire(onlyAlarm());
        assertEquals("riego-matutino", shown(1035).getChannelId());

        createChannel("riego-registro");
        worker(new JSONArray(), alert(1036, "riego-registro", at, true));
        fire(onlyAlarm());
        assertEquals("riego-registro", shown(1036).getChannelId());
    }

    @Test
    public void sigueProgramadoTrasReiniciarElTelefono() throws JSONException {
        worker(new JSONArray(), alert(1015, "riego-matutino", at, true));
        // Al apagarse, Android olvida las alarmas.
        ScheduledAlarm before = onlyAlarm();
        before.operation.cancel();
        context.getSystemService(AlarmManager.class).cancel(before.operation);
        assertTrue(alarms().isEmpty());

        new LocalNotificationRestoreReceiver().onReceive(context, new Intent(Intent.ACTION_BOOT_COMPLETED));
        assertEquals(at, onlyAlarm().getTriggerAtMs());
    }

    @Test
    public void sinPermisoDeAlarmasExactasIgualSeProgramaYUnPlanDanadoNoCierraLaApp() throws JSONException {
        ShadowAlarmManager.setCanScheduleExactAlarms(false);
        worker(new JSONArray(), alert(1015, "riego-matutino", at, true));
        assertEquals(at, onlyAlarm().getTriggerAtMs());

        for (String broken : new String[] { "{", "{}", "{\"cancel\":[],\"notifications\":[{\"id\":1}]}" }) save(broken);
        assertEquals("quedan los avisos que ya había", 1, alarms().size());
    }

    // ───────────── Ayudas ─────────────

    /** Lo que deja el worker (saveAlerts en runner/background.ts). */
    private void worker(JSONArray cancel, JSONObject... alerts) throws JSONException {
        JSONObject plan = new JSONObject().put("at", System.nanoTime()).put("cancel", cancel);
        save(plan.put("notifications", new JSONArray(List.of(alerts))).toString());
    }

    private void save(String plan) {
        context.getSharedPreferences(RiegoApplication.RUNNER_PREFS, Context.MODE_PRIVATE).edit().putString("alerts", plan).apply();
        shadowOf(Looper.getMainLooper()).idle();
    }

    private static JSONObject alert(int id, String channel, long at, boolean buttons) throws JSONException {
        return new JSONObject()
            .put("id", id)
            .put("title", "💧 Hoy toca regar el pasto (15 min)")
            .put("body", BODY)
            .put("channelId", channel)
            .put("at", at)
            .put("actionTypeId", buttons ? "RIEGO_ACTIONS" : JSONObject.NULL)
            .put("extra", new JSONObject().put("date", "2026-11-21").put("mm", 9));
    }

    private void createChannel(String id) {
        notifications.createNotificationChannel(new NotificationChannel(id, id, NotificationManager.IMPORTANCE_HIGH));
    }

    private List<ScheduledAlarm> alarms() {
        return shadowOf(context.getSystemService(AlarmManager.class)).getScheduledAlarms();
    }

    private ScheduledAlarm onlyAlarm() {
        assertEquals(1, alarms().size());
        return alarms().get(0);
    }

    /** Llega la hora: Android entrega la alarma a quien muestra el aviso. */
    private void fire(ScheduledAlarm alarm) {
        Intent intent = shadowOf(alarm.operation).getSavedIntent();
        assertEquals(TimedNotificationPublisher.class.getName(), intent.getComponent().getClassName());
        new TimedNotificationPublisher().onReceive(context, intent);
        context.getSystemService(AlarmManager.class).cancel(alarm.operation);
    }

    private Notification shown(int id) {
        for (StatusBarNotification n : notifications.getActiveNotifications()) if (n.getId() == id) return n.getNotification();
        return null;
    }
}
