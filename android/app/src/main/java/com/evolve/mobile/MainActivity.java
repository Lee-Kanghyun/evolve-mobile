package com.evolve.mobile;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(Color.parseColor("#1d2021"));
            window.setNavigationBarColor(Color.parseColor("#181a1b"));
        }
    }

    @Override
    public void onPause() {
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().evaluateJavascript("if (window.evolveFlushSave) window.evolveFlushSave();", null);
        }
        super.onPause();
    }
}
