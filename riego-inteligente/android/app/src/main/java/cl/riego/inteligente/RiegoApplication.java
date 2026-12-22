package cl.riego.inteligente;

import android.app.Application;
import android.content.SharedPreferences;
import cl.riego.inteligente.alerts.RiegoAlerts;
import cl.riego.inteligente.widget.RiegoWidget;
import cl.riego.inteligente.widget.WidgetTimer;

/**
 * Al arrancar la app (también cuando Android la despierta solo para el worker en segundo plano). El worker
 * (runner/background.ts) corre en este mismo proceso, pero solo puede escribir en su almacén: aquí se escucha para
 * redibujar el widget y programar los avisos en cuanto deja datos nuevos. También se escucha el cronómetro de riego, que
 * escriben la app y el widget.
 */
public class RiegoApplication extends Application {

    /** Almacén del worker (CapacitorKV): se llama como la etiqueta del BackgroundRunner en capacitor.config.ts. */
    public static final String RUNNER_PREFS = "cl.riego.inteligente.check";

    /** SharedPreferences guarda a quienes escuchan con referencias débiles: hay que conservarlo. */
    private SharedPreferences.OnSharedPreferenceChangeListener runnerWatcher;
    private SharedPreferences.OnSharedPreferenceChangeListener timerWatcher;

    @Override
    public void onCreate() {
        super.onCreate();
        runnerWatcher = (prefs, key) -> {
            if (RiegoWidget.RUNNER_KEY.equals(key)) RiegoWidget.refreshAll(this);
            else if (RiegoAlerts.RUNNER_KEY.equals(key)) RiegoAlerts.apply(this, prefs.getString(key, null));
        };
        getSharedPreferences(RUNNER_PREFS, MODE_PRIVATE).registerOnSharedPreferenceChangeListener(runnerWatcher);
        timerWatcher = (prefs, key) -> WidgetTimer.changed(this, key);
        getSharedPreferences(WidgetTimer.APP_PREFS, MODE_PRIVATE).registerOnSharedPreferenceChangeListener(timerWatcher);
    }
}
