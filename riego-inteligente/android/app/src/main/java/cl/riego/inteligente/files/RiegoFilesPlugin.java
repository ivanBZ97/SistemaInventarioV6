package cl.riego.inteligente.files;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.result.ActivityResult;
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
import java.nio.charset.StandardCharsets;

/** Puente con la app (src/app/core/files.ts): guarda un texto como archivo donde el usuario elija. No necesita permisos. */
@CapacitorPlugin(name = "RiegoFiles")
public class RiegoFilesPlugin extends Plugin {

    /** Abre el diálogo "Guardar" de Android con el nombre propuesto. */
    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        String text = call.getString("text");
        if (name == null || text == null) {
            call.reject("Falta el nombre o el contenido del archivo");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, name);
        // El contenido espera en un archivo temporal: si Android cierra la app mientras se elige el lugar, igual se guarda.
        try (OutputStream out = new FileOutputStream(pending())) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            call.reject("No se pudo preparar el archivo", e);
            return;
        }
        try {
            startActivityForResult(call, intent, "onPlaceChosen");
        } catch (ActivityNotFoundException e) {
            call.reject("Este teléfono no tiene dónde guardar archivos", e);
        }
    }

    /** El usuario eligió dónde guardar o cerró el diálogo. `call` es null si Android cerró la app mientras tanto. */
    @ActivityCallback
    void onPlaceChosen(PluginCall call, ActivityResult result) {
        Uri place = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
        try {
            if (place != null) copyTo(place);
            if (call != null) call.resolve(new JSObject().put("saved", place != null));
        } catch (IOException e) {
            if (call != null) call.reject("No se pudo escribir el archivo", e);
        } finally {
            pending().delete();
        }
    }

    /**
     * Capacitor guarda los datos de la llamada en el estado de la pantalla mientras hay otra abierta. El contenido del
     * archivo no cabe ahí (Android cerraría la app) y no hace falta: está en el archivo temporal.
     */
    @Override
    protected Bundle saveInstanceState() {
        return null;
    }

    private File pending() {
        return new File(getContext().getCacheDir(), "por-guardar.tmp");
    }

    private void copyTo(Uri place) throws IOException {
        try (
            InputStream in = new FileInputStream(pending());
            OutputStream out = getContext().getContentResolver().openOutputStream(place, "wt")
        ) {
            if (out == null) throw new IOException("No se pudo abrir el archivo elegido");
            byte[] buffer = new byte[8192];
            for (int n = in.read(buffer); n > 0; n = in.read(buffer)) out.write(buffer, 0, n);
        }
    }
}
