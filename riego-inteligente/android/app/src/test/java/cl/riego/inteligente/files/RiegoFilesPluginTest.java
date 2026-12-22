package cl.riego.inteligente.files;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** Guardar un archivo donde elija el usuario: el diálogo de Android, el contenido y qué se le responde a la app. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class RiegoFilesPluginTest {

    private static final Uri PLACE = Uri.parse("content://descargas/copia.json");
    private static final String TEXT = "{\"lugar\":\"Peñalolén\"}";

    private final ByteArrayOutputStream file = new ByteArrayOutputStream();
    private Context context;
    private Intent dialog;
    private JSObject answer;
    private RiegoFilesPlugin plugin;
    private PluginCall call;

    @Before
    public void setUp() {
        context = RuntimeEnvironment.getApplication();
        shadowOf(context.getContentResolver()).registerOutputStream(PLACE, file);
        plugin = new RiegoFilesPlugin() {
            @Override
            public Context getContext() {
                return context;
            }

            @Override
            public void startActivityForResult(PluginCall call, Intent intent, String callbackName) {
                dialog = intent;
            }
        };
        JSObject options = new JSObject().put("name", "copia.json").put("type", "application/json").put("text", TEXT);
        call = new PluginCall(null, "RiegoFiles", "1", "save", options) {
            @Override
            public void resolve(JSObject data) {
                answer = data;
            }
        };
        plugin.save(call);
    }

    @Test
    public void guardaElContenidoEnElLugarElegido() {
        assertEquals(Intent.ACTION_CREATE_DOCUMENT, dialog.getAction());
        assertEquals("application/json", dialog.getType());
        assertEquals("copia.json", dialog.getStringExtra(Intent.EXTRA_TITLE));
        assertNull("el contenido no va en el estado de la pantalla: no cabe", plugin.saveInstanceState());

        plugin.onPlaceChosen(call, new ActivityResult(Activity.RESULT_OK, new Intent().setData(PLACE)));
        assertEquals(TEXT, new String(file.toByteArray(), StandardCharsets.UTF_8));
        assertTrue(answer.optBoolean("saved"));
        assertFalse("no queda una copia suelta en el teléfono", pending().exists());
    }

    @Test
    public void siSeArrepienteNoGuardaNada() {
        plugin.onPlaceChosen(call, new ActivityResult(Activity.RESULT_CANCELED, null));
        assertFalse(answer.optBoolean("saved", true));
        assertEquals(0, file.size());
        assertFalse(pending().exists());
    }

    @Test
    public void siAndroidCerroLaAppMientrasElegiaIgualLoGuarda() {
        plugin.onPlaceChosen(null, new ActivityResult(Activity.RESULT_OK, new Intent().setData(PLACE)));
        assertEquals(TEXT, new String(file.toByteArray(), StandardCharsets.UTF_8));
    }

    private File pending() {
        return new File(context.getCacheDir(), "por-guardar.tmp");
    }
}
