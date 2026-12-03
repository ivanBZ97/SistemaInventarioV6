package cl.riego.inteligente.widget;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Puente con la app (src/app/core/widget.service.ts): le entrega los datos al widget y ofrece ponerlo en el inicio. */
@CapacitorPlugin(name = "RiegoWidget")
public class RiegoWidgetPlugin extends Plugin {

    /** Datos nuevos (JSON de widgetData): se guardan y el widget se redibuja al instante. */
    @PluginMethod
    public void update(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("Faltan los datos del widget");
            return;
        }
        WidgetFrames.saveFromApp(getContext(), data);
        RiegoWidget.refreshAll(getContext());
        call.resolve();
    }

    /** Cuántos hay en la pantalla de inicio y si Android permite agregarlo desde la app. */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("installed", RiegoWidget.ids(getContext()).length);
        result.put("canPin", canPin());
        call.resolve(result);
    }

    /** Pide a Android que agregue el widget (muestra su propio aviso para confirmar y elegir dónde). */
    @PluginMethod
    public void pin(PluginCall call) {
        boolean requested = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
            if (manager.isRequestPinAppWidgetSupported()) {
                requested = manager.requestPinAppWidget(new ComponentName(getContext(), RiegoWidget.class), null, null);
            }
        }
        JSObject result = new JSObject();
        result.put("requested", requested);
        call.resolve(result);
    }

    private boolean canPin() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && AppWidgetManager.getInstance(getContext()).isRequestPinAppWidgetSupported();
    }
}
