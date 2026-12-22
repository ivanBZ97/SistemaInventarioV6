package cl.riego.inteligente.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Looper;
import cl.riego.inteligente.RiegoApplication;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TreeSet;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlarmManager;

/** El cronómetro desde el widget: lo que guarda para la app y el worker, y los avisos que deja programados. */
@RunWith(RobolectricTestRunner.class)
@Config(application = RiegoApplication.class, sdk = 34)
public class WidgetTimerTest {

    private static final long MIN = 60_000;

    private Context context;
    private SharedPreferences app;
    private long now;

    @Before
    public void setUp() throws JSONException {
        ShadowAlarmManager.setCanScheduleExactAlarms(true);
        context = RuntimeEnvironment.getApplication();
        app = context.getSharedPreferences(WidgetTimer.APP_PREFS, Context.MODE_PRIVATE);
        // Mañana a mediodía: los avisos quedan en el futuro y las pruebas no cruzan la medianoche.
        Calendar noon = Calendar.getInstance();
        noon.add(Calendar.DATE, 1);
        noon.set(Calendar.HOUR_OF_DAY, 12);
        now = noon.getTimeInMillis();
        WidgetTimer.clock = () -> now;
        // Lo que deja widgetData (widget.ts) un día de riego: 20 min en dos partes.
        JSONObject timer = new JSONObject()
            .put("targetMin", 20)
            .put("mm", 12)
            .put("parts", 2)
            .put("startedAt", 0)
            .put("elapsedMs", 0)
            .put("runningSince", 0)
            .put("alerts", new JSONArray().put(alert(2, 10)).put(alert(null, 20)));
        JSONObject frame = new JSONObject()
            .put("date", new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(now)))
            .put("value", "20")
            .put("start", new JSONObject().put("timer", timer).put("cancel", new JSONArray().put(1033)));
        JSONObject timers = new JSONObject();
        for (String state : new String[] { "running", "paused", "done" }) timers.put(state, new JSONObject().put("phrase", state));
        WidgetFrames.saveFromApp(
            context,
            new JSONObject().put("v", 1).put("at", now).put("frames", new JSONArray().put(frame)).put("timer", timers).toString()
        );
    }

    @After
    public void tearDown() {
        WidgetTimer.clock = System::currentTimeMillis;
    }

    @Test
    public void empezarDejaElRiegoParaLaAppYElWorkerConSusAvisos() throws JSONException {
        tap(WidgetTimer.ACTION_START);
        JSONObject timer = new JSONObject(app.getString("timer", null));
        assertEquals(now, timer.getLong("startedAt"));
        assertEquals(now, timer.getLong("runningSince"));
        assertEquals(20, timer.getInt("targetMin"));
        assertEquals("[1040, 1042]", alerts());
        assertTrue(alarms().contains(now + 10 * MIN) && alarms().contains(now + 20 * MIN));
        assertEquals("running", WidgetFrames.now(context).phrase);
        assertEquals(1, worker().length());
        assertEquals(now, worker().getJSONObject(0).getLong("startedAt"));

        // Un segundo toque que llega tarde no lo reinicia.
        now += 2 * MIN;
        tap(WidgetTimer.ACTION_START);
        assertEquals(now - 2 * MIN, new JSONObject(app.getString("timer", null)).getLong("startedAt"));
    }

    @Test
    public void enPausaNoCorreNiAvisaYAlSeguirTodoSeCorre() {
        tap(WidgetTimer.ACTION_START);
        now += 12 * MIN;
        tap(WidgetTimer.ACTION_PAUSE);
        assertEquals("[]", alerts());
        assertEquals("paused", WidgetFrames.now(context).phrase);
        now += 30 * MIN;
        assertEquals(8 * MIN, WidgetTimer.read(context).leftMs(now));
        tap(WidgetTimer.ACTION_RESUME);
        assertEquals(now + 8 * MIN, WidgetTimer.read(context).endsAt());
        assertEquals("[1040]", alerts());
        // Olvidado en pausa: vuelve lo de siempre.
        tap(WidgetTimer.ACTION_PAUSE);
        now += 121 * MIN;
        assertEquals("", WidgetFrames.now(context).phrase);
    }

    @Test
    public void unToquePorErrorSeCancela() throws JSONException {
        tap(WidgetTimer.ACTION_START);
        now += 10_000;
        tap(WidgetTimer.ACTION_PAUSE);
        assertEquals(WidgetTimer.State.FORGOTTEN, WidgetTimer.read(context).state(now));
        assertEquals("", WidgetFrames.now(context).phrase);
        tap(WidgetTimer.ACTION_START);
        assertEquals(1, worker().length());
    }

    @Test
    public void terminadoQuedaEnLaListaSiSeEmpiezaOtroSinAbrirLaApp() throws JSONException {
        tap(WidgetTimer.ACTION_START);
        long first = now;
        now += 21 * MIN;
        tap(WidgetTimer.ACTION_END);
        assertEquals("done", WidgetFrames.now(context).phrase);
        tap(WidgetTimer.ACTION_START);
        JSONArray done = new JSONArray(app.getString("timersDone", null));
        assertEquals(first, done.getJSONObject(0).getLong("startedAt"));
        assertEquals(2, worker().length());

        // La app los anotó: no queda nada.
        app.edit().putString("timersDone", "[]").putString("timer", "null").apply();
        idle();
        assertNull(WidgetTimer.read(context));
        assertEquals(0, worker().length());
    }

    @Test
    public void sinRiegoHoyNoEmpiezaYLasAccionesAjenasSiguenDeLargo() throws JSONException {
        WidgetFrames.saveFromApp(context, new JSONObject().put("v", 1).put("at", now).put("frames", new JSONArray()).put("idle", new JSONObject()).toString());
        tap(WidgetTimer.ACTION_START);
        assertNull(app.getString("timer", null));
        assertFalse(WidgetTimer.handle(context, "android.appwidget.action.APPWIDGET_UPDATE"));
    }

    private static JSONObject alert(Integer part, int minutes) throws JSONException {
        return new JSONObject()
            .put("part", part == null ? JSONObject.NULL : part)
            .put("afterMs", minutes * MIN)
            .put("title", "t")
            .put("body", "b");
    }

    private void tap(String action) {
        assertTrue(WidgetTimer.handle(context, action));
        idle();
    }

    private static void idle() {
        shadowOf(Looper.getMainLooper()).idle();
    }

    private JSONArray worker() throws JSONException {
        return new JSONArray(context.getSharedPreferences(RiegoApplication.RUNNER_PREFS, Context.MODE_PRIVATE).getString("timers", null));
    }

    /** Los avisos programados. */
    private String alerts() {
        List<String> ids = new NotificationStorage(context).getSavedNotificationIds();
        return new TreeSet<>(ids).toString();
    }

    private TreeSet<Long> alarms() {
        TreeSet<Long> times = new TreeSet<>();
        for (ShadowAlarmManager.ScheduledAlarm a : shadowOf(context.getSystemService(AlarmManager.class)).getScheduledAlarms()) {
            times.add(a.getTriggerAtMs());
        }
        return times;
    }
}
