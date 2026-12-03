package cl.riego.inteligente;

import android.os.Bundle;
import cl.riego.inteligente.widget.RiegoWidgetPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin propio de la app (los de npm se registran solos).
        registerPlugin(RiegoWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
