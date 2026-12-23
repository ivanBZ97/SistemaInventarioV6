package cl.riego.inteligente;

import android.os.Bundle;
import androidx.core.content.ContextCompat;
import cl.riego.inteligente.files.RiegoFilesPlugin;
import cl.riego.inteligente.update.RiegoUpdatePlugin;
import cl.riego.inteligente.widget.RiegoWidgetPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins propios de la app (los de npm se registran solos).
        registerPlugin(RiegoWidgetPlugin.class);
        registerPlugin(RiegoFilesPlugin.class);
        registerPlugin(RiegoUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        // Mientras la página carga se ve el cielo de la pantalla de inicio, no un destello blanco.
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(ContextCompat.getColor(this, R.color.sky));
    }
}
