package cl.riego.inteligente;

import android.app.Application;
import android.content.SharedPreferences;
import cl.riego.inteligente.widget.RiegoWidget;

/** Al arrancar la app (también cuando Android la despierta solo para el worker en segundo plano). */
public class RiegoApplication extends Application {

    /** SharedPreferences guarda a quienes escuchan con referencias débiles: hay que conservarlo. */
    private SharedPreferences.OnSharedPreferenceChangeListener widgetWatcher;

    @Override
    public void onCreate() {
        super.onCreate();
        widgetWatcher = RiegoWidget.watchRunner(this);
    }
}
