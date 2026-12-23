package cl.riego.inteligente.widget;

import static org.junit.Assert.assertEquals;

import android.app.Application;
import android.content.Context;
import java.util.Calendar;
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

/** El cuadro del widget según la hora: de noche se le pone encima lo que cambia (WidgetFrame.night en widget.ts). */
@RunWith(RobolectricTestRunner.class)
@Config(application = Application.class, sdk = 34)
public class WidgetFramesTest {

    private Context context;

    @Before
    public void setUp() {
        context = RuntimeEnvironment.getApplication();
    }

    @After
    public void tearDown() {
        WidgetTimer.clock = System::currentTimeMillis;
    }

    private void save(JSONObject night) throws JSONException {
        JSONObject frame = new JSONObject()
            .put("date", "2026-12-23")
            .put("tone", "ok")
            .put("value", "2")
            .put("phrase", "¡Qué rico!")
            .put("mascot", "happy")
            .put("touch", new JSONArray().put("¡Yupi!"))
            .put("dog", new JSONObject().put("coat", "black").put("touch", new JSONArray().put("¡Guau!")));
        if (night != null) frame.put("night", night);
        WidgetFrames.saveFromApp(context, new JSONObject().put("v", 1).put("at", 1).put("frames", new JSONArray().put(frame)).toString());
    }

    private WidgetFrames.Frame at(int hour, int minute) {
        Calendar time = Calendar.getInstance();
        time.set(2026, Calendar.DECEMBER, 23, hour, minute, 0);
        WidgetTimer.clock = time::getTimeInMillis;
        return WidgetFrames.now(context);
    }

    @Test
    public void deNocheDuermenYAlAmanecerDespiertan() throws JSONException {
        save(
            new JSONObject()
                .put("tone", "idle")
                .put("phrase", "Buenas noches.")
                .put("mascot", "sleep")
                .put("touch", new JSONArray())
                .put("dog", new JSONObject().put("coat", "black").put("touch", new JSONArray()))
        );
        for (int[] night : new int[][] { { 21, 0 }, { 23, 59 }, { 0, 0 }, { 6, 29 } }) {
            WidgetFrames.Frame frame = at(night[0], night[1]);
            assertEquals("idle sleep 2 Buenas noches.", frame.tone + " " + frame.mascot + " " + frame.value + " " + frame.phrase);
            assertEquals(0, frame.touch.length + frame.dogTouch.length);
        }
        for (int[] day : new int[][] { { 6, 30 }, { 12, 0 }, { 20, 59 } }) {
            WidgetFrames.Frame frame = at(day[0], day[1]);
            assertEquals("ok happy 2 ¡Qué rico!", frame.tone + " " + frame.mascot + " " + frame.value + " " + frame.phrase);
            assertEquals(1, frame.dogTouch.length);
        }
    }

    @Test
    public void losDatosDeUnaVersionAnteriorSeVenComoAntes() throws JSONException {
        save(null);
        assertEquals("ok", at(22, 0).tone);
    }
}
