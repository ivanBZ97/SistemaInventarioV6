package cl.riego.inteligente;

import android.app.Application;
import android.content.SharedPreferences;
import cl.riego.inteligente.alerts.RiegoAlerts;
import cl.riego.inteligente.widget.RiegoWidget;

/**
 * Al arrancar la app (también cuando Android la despierta solo para el worker en segundo plano). El worker
 * (runner/background.ts) corre en este mismo proceso, pero solo puede escribir en su almacén: aquí se escucha para
 * redibujar el widget y programar los avisos en cuanto deja datos nuevos.
 */
public class RiegoApplication extends Application {

    /** Almacén del worker (CapacitorKV): se llama como la etiqueta del BackgroundRunner en capacitor.config.ts. */
    public static final String RUNNER_PREFS = "cl.riego.inteligente.check";

    /** SharedPreferences guarda a quienes escuchan con referencias débiles: hay que conservarlo. */
    private SharedPreferences.OnSharedPreferenceChangeListener runnerWatcher;

    @Override
    public void onCreate() {
        super.onCreate();
        runnerWatcher = (prefs, key) -> {
            if (RiegoWidget.RUNNER_KEY.equals(key)) RiegoWidget.refreshAll(this);
            else if (RiegoAlerts.RUNNER_KEY.equals(key)) RiegoAlerts.apply(this, prefs.getString(key, null));
        };
        getSharedPreferences(RUNNER_PREFS, MODE_PRIVATE).registerOnSharedPreferenceChangeListener(runnerWatcher);
    }
}
