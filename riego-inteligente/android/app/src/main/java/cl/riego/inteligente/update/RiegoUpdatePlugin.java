package cl.riego.inteligente.update;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Puente con la app (src/app/core/update.service.ts): baja la versión nueva, comprueba su huella y abre el instalador de
 * Android, que siempre pide confirmar y solo acepta un APK firmado con la misma clave.
 */
@CapacitorPlugin(name = "RiegoUpdate")
public class RiegoUpdatePlugin extends Plugin {

    private static final int TIMEOUT_MS = 20_000;

    /** Al abrir la app ya actualizada, el APK que se instaló sobra. */
    @Override
    public void load() {
        background(() -> clean(installedRun()));
    }

    /** Baja `url` y comprueba que su sha256 sea el publicado. Avisa el avance ("progress", en %). */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        Integer run = call.getInt("run");
        if (url == null || !url.startsWith("https://") || sha256 == null || run == null) {
            call.reject("Faltan datos de la versión nueva");
            return;
        }
        background(() -> {
            File apk = apk(run);
            try {
                // Ya bajada (se cerró el instalador sin instalar): se usa la misma.
                if (!apk.exists() || !sha256.equalsIgnoreCase(copy(new FileInputStream(apk), null, 0))) {
                    clean(Long.MAX_VALUE);
                    fetch(url, sha256, apk);
                }
                call.resolve();
            } catch (IOException e) {
                call.reject("No se pudo bajar la versión nueva", e);
            }
        });
    }

    /** Abre el instalador; la primera vez, Android pide permitir que esta app instale. Responde si se abrió. */
    @PluginMethod
    public void install(PluginCall call) {
        if (canInstall()) {
            openInstaller(call);
            return;
        }
        Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
        try {
            startActivityForResult(call, settings, "onPermission");
        } catch (ActivityNotFoundException e) {
            call.reject("Este teléfono no deja dar el permiso", e);
        }
    }

    /** Volvió de los ajustes. `call` es null si Android cerró la app mientras tanto: basta con tocar «Actualizar» otra vez. */
    @ActivityCallback
    void onPermission(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (canInstall()) openInstaller(call);
        else call.resolve(new JSObject().put("opened", false));
    }

    /** En un hilo propio: las llamadas de todos los plugins comparten uno solo y la descarga lo dejaría ocupado. */
    void background(Runnable task) {
        new Thread(task, "riego-update").start();
    }

    boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void openInstaller(PluginCall call) {
        Integer run = call.getInt("run");
        File apk = run == null ? null : apk(run);
        if (apk == null || !apk.exists()) {
            call.reject("Falta bajar la versión nueva");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uriOf(apk), "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (ActivityNotFoundException e) {
            call.reject("No se pudo abrir el instalador", e);
        }
    }

    Uri uriOf(File apk) {
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
    }

    /** Lo que responde el servidor: el largo (-1 si no lo dice) y el contenido. */
    static final class Download {

        final InputStream in;
        final long size;

        Download(InputStream in, long size) {
            this.in = in;
            this.size = size;
        }
    }

    Download open(String url) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
            connection.disconnect();
            throw new IOException("HTTP " + connection.getResponseCode());
        }
        return new Download(connection.getInputStream(), connection.getContentLengthLong());
    }

    /** Se baja con otro nombre: el definitivo solo lo lleva un archivo completo y comprobado. */
    private void fetch(String url, String sha256, File apk) throws IOException {
        File partial = new File(folder(), "bajando.tmp");
        try {
            Download download = open(url);
            String got;
            try (OutputStream out = new FileOutputStream(partial)) {
                got = copy(download.in, out, download.size);
            }
            if (!sha256.equalsIgnoreCase(got)) throw new IOException("El archivo no es el publicado");
            if (!partial.renameTo(apk)) throw new IOException("No se pudo guardar");
        } finally {
            partial.delete();
        }
    }

    /** Copia todo a `out` (si hay) y devuelve su sha256. Con `size` conocido avisa cada 1 %. */
    private String copy(InputStream source, OutputStream out, long size) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
        try (InputStream in = source) {
            byte[] buffer = new byte[64 * 1024];
            long done = 0;
            int told = -1;
            for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
                digest.update(buffer, 0, n);
                if (out != null) out.write(buffer, 0, n);
                done += n;
                int percent = size > 0 ? (int) Math.min(100, (done * 100) / size) : -1;
                if (percent > told) {
                    told = percent;
                    progress(percent);
                }
            }
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    void progress(int percent) {
        notifyListeners("progress", new JSObject().put("percent", percent));
    }

    /** Borra los APK bajados hasta esa versión y las descargas a medias. */
    private void clean(long upToRun) {
        File[] files = folder().listFiles();
        if (files == null) return;
        for (File file : files) {
            String run = file.getName().replaceAll("\\D", "");
            if (run.isEmpty() || Long.parseLong(run) <= upToRun) file.delete();
        }
    }

    /** El número de build de la app instalada. */
    long installedRun() {
        Context context = getContext();
        try {
            return PackageInfoCompat.getLongVersionCode(context.getPackageManager().getPackageInfo(context.getPackageName(), 0));
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    File apk(int run) {
        return new File(folder(), "riego-" + run + ".apk");
    }

    private File folder() {
        File folder = new File(getContext().getCacheDir(), "update");
        folder.mkdirs();
        return folder;
    }
}
