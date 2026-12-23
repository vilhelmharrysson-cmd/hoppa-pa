package se.hoppapa.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AudioMixPlugin.class); // ljudmixning med Spotify m.fl., se AudioMixPlugin.java
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
