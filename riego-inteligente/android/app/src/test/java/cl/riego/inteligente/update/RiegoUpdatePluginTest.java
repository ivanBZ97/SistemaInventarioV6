package cl.riego.inteligente.update;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** Actualizar la app: bajar el APK, comprobarlo, pedir el permiso una vez y abrir el instalador de Android. */
@RunWith(RobolectricTestRunner.class)
@Config(application = Application.class, sdk = 34)
public class RiegoUpdatePluginTest {

    private static final byte[] APK = "abc".getBytes(StandardCharsets.UTF_8);
    /** sha256 de "abc" (ejemplo de la norma FIPS 180-2). */
    private static final String SHA = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    private final List<Integer> progress = new ArrayList<>();
    private Application context;
    private RiegoUpdatePlugin plugin;
    private int downloads;
    private boolean allowed = true;
    private Intent asked;
    private boolean done;
    private JSObject answer;
    private String error;

    @Before
    public void setUp() {
        context = RuntimeEnvironment.getApplication();
        plugin = new RiegoUpdatePlugin() {
            @Override
            public Context getContext() {
                return context;
            }

            @Override
            void background(Runnable task) {
                task.run();
            }

            @Override
            Download open(String url) throws IOException {
                downloads++;
                if (url.endsWith("caido")) throw new IOException("HTTP 404");
                return new Download(new ByteArrayInputStream(APK), APK.length);
            }

            @Override
            boolean canInstall() {
                return allowed;
            }

            @Override
            long installedRun() {
                return 56;
            }

            @Override
            Uri uriOf(File apk) {
                return Uri.parse("content://apk/" + apk.getName());
            }

            @Override
            void progress(int percent) {
                progress.add(percent);
            }

            @Override
            public void startActivityForResult(PluginCall call, Intent intent, String callbackName) {
                asked = intent;
            }
        };
    }

    private PluginCall call(String url, String sha256) {
        done = false;
        answer = null;
        error = null;
        JSObject options = new JSObject().put("url", url).put("sha256", sha256).put("run", 57);
        return new PluginCall(null, "RiegoUpdate", "1", "x", options) {
            @Override
            public void resolve() {
                done = true;
            }

            @Override
            public void resolve(JSObject data) {
                done = true;
                answer = data;
            }

            @Override
            public void reject(String message) {
                error = message;
            }

            @Override
            public void reject(String message, Exception e) {
                error = message;
            }
        };
    }

    @Test
    public void bajaLoPublicadoYNoLoVuelveABajar() throws IOException {
        plugin.download(call("https://x/apk", SHA));
        assertTrue(done);
        assertEquals(List.of(100), progress);
        assertEquals("abc", new String(Files.readAllBytes(plugin.apk(57).toPath()), StandardCharsets.UTF_8));

        plugin.download(call("https://x/apk", SHA));
        assertTrue(done);
        assertEquals("ya estaba bajado", 1, downloads);
    }

    @Test
    public void unArchivoDistintoDelPublicadoSeDescarta() {
        plugin.download(call("https://x/apk", SHA.replace('b', 'c')));
        assertNotNull(error);
        assertFalse(plugin.apk(57).exists());
        plugin.download(call("https://x/caido", SHA));
        assertNotNull(error);
        plugin.download(call("http://x/apk", SHA));
        assertNotNull("solo por conexión segura", error);
        assertEquals(2, downloads);
        plugin.install(call("https://x/apk", SHA));
        assertNotNull("no hay nada que instalar", error);
        assertNull(shadowOf(context).getNextStartedActivity());
    }

    @Test
    public void pideElPermisoYAbreElInstalador() {
        allowed = false;
        plugin.download(call("https://x/apk", SHA));
        PluginCall install = call("https://x/apk", SHA);
        plugin.install(install);
        assertEquals(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, asked.getAction());
        plugin.onPermission(install, new ActivityResult(Activity.RESULT_CANCELED, null));
        assertFalse("no dio el permiso", answer.optBoolean("opened", true));

        allowed = true;
        plugin.onPermission(install, new ActivityResult(Activity.RESULT_CANCELED, null));
        assertTrue(answer.optBoolean("opened"));
        Intent installer = shadowOf(context).getNextStartedActivity();
        assertEquals("application/vnd.android.package-archive", installer.getType());
        assertEquals("content://apk/riego-57.apk", installer.getDataString());
        assertTrue((installer.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
        plugin.onPermission(null, new ActivityResult(Activity.RESULT_OK, null));
    }

    @Test
    public void alAbrirBorraLoYaInstaladoYConservaLoPendiente() throws IOException {
        plugin.download(call("https://x/apk", SHA));
        Files.write(plugin.apk(56).toPath(), APK);
        plugin.load();
        assertFalse(plugin.apk(56).exists());
        assertTrue(plugin.apk(57).exists());
    }
}
