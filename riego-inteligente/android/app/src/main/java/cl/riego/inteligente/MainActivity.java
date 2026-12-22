package cl.riego.inteligente;

import android.os.Bundle;
import cl.riego.inteligente.files.RiegoFilesPlugin;
import cl.riego.inteligente.widget.RiegoWidgetPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins propios de la app (los de npm se registran solos).
        registerPlugin(RiegoWidgetPlugin.class);
        registerPlugin(RiegoFilesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
