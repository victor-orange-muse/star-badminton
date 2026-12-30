package io.github.victororangemuse.starbadminton;

import android.app.Activity;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import java.net.*;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Locale;
import java.util.Set;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedDispatcher;

public final class GameActivity extends Activity {
    private static final String GAME = "file:///android_asset/index.html";
    private WebView game;
    private TextToSpeech tts;
    private volatile boolean voiceReady;
    private Vibrator motor;
    private final RoomBridge room = new RoomBridge();

    private final class RoomBridge {
        private volatile LanServer active;
        private final ArrayList<InetAddress> choices = new ArrayList<>();

        @JavascriptInterface public synchronized String addresses() {
            choices.clear();
            try {
                for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    String name = nic.getName().toLowerCase(Locale.ROOT);
                    if (!name.matches("(wlan|swlan|wifi|ap|softap|sap|eth|bridge|br).*")) continue;
                    try {
                        if (!nic.isUp()) continue;
                    } catch (SocketException | SecurityException unavailable) { continue; }
                    for (InetAddress ip : Collections.list(nic.getInetAddresses())) {
                        if (ip instanceof Inet4Address && ip.isSiteLocalAddress()) {
                            boolean hotspot = name.contains("ap") || name.startsWith("br");
                            choices.add(hotspot ? 0 : choices.size(), ip);
                        }
                    }
                }
            } catch (SocketException | SecurityException ignored) {}
            ArrayList<String> result = new ArrayList<>();
            for (InetAddress ip : choices) result.add(ip.getHostAddress());
            return String.join(",", result);
        }

        @JavascriptInterface public synchronized String create(int index) {
            if (index < 0 || index >= choices.size()) return "";
            stop();
            try {
                active = new LanServer(choices.get(index), () -> getAssets().open("index.html"),
                    () -> runOnUiThread(() -> {
                        // Only signal availability. Never evaluate network data as script.
                        if (active != null && !isDestroyed())
                            game.evaluateJavascript("window.starRoomPending?.()", null);
                    }));
                return active.url();
            } catch (java.io.IOException | SecurityException unavailable) { return ""; }
        }
        @JavascriptInterface public String poll() {
            LanServer server = active;
            return server == null ? null : server.poll();
        }
        @JavascriptInterface public void send(String packet) {
            LanServer server = active;
            if (server != null) server.send(packet);
        }
        @JavascriptInterface public synchronized void stop() {
            if (active != null) active.close();
            active = null;
        }
    }

    // Only the bundled page is loaded. Expose bounded scores and short taps, no arbitrary speech.
    private final class CourtOutput {
        @JavascriptInterface public boolean hasVoice() { return voiceReady; }
        @JavascriptInterface public boolean hasMotor() { return motor != null && motor.hasVibrator(); }
        @JavascriptInterface public void pulseImpact(int ms, int amplitude) {
            if (!hasMotor() || ms < 1 || ms > 35 || amplitude < 1 || amplitude > 255) return;
            int level = motor.hasAmplitudeControl() ? amplitude : VibrationEffect.DEFAULT_AMPLITUDE;
            motor.vibrate(VibrationEffect.createOneShot(ms, level));
        }
        @JavascriptInterface public void pulse(int ms) {
            if (hasMotor() && ms > 0 && ms <= 35)
                motor.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
        }
        @JavascriptInterface public void score(int a, int b) {
            if (a < 0 || a > 7 || b < 0 || b > 7) return;
            final String numbers = "零一二三四五六七";
            runOnUiThread(() -> {
                if (voiceReady && hasWindowFocus())
                    tts.speak(numbers.charAt(a) + "比" + numbers.charAt(b), TextToSpeech.QUEUE_FLUSH, null, "score");
            });
        }
        @JavascriptInterface public void stopCall() {
            runOnUiThread(() -> { if (tts != null) tts.stop(); });
        }
    }

    private void initCourtAudio() {
        motor = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        tts = new TextToSpeech(this, status -> runOnUiThread(() -> {
            if (status != TextToSpeech.SUCCESS || tts == null) return;
            Set<Voice> voices = tts.getVoices();
            if (voices == null) return;
            for (Voice v : voices) {
                Locale locale = v.getLocale();
                boolean mandarin = "zh".equals(locale.getLanguage())
                    && ("CN".equals(locale.getCountry()) || "Hans".equals(locale.getScript()));
                if (mandarin && !v.isNetworkConnectionRequired()
                        && !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
                        && tts.setVoice(v) == TextToSpeech.SUCCESS) {
                    tts.setSpeechRate(1.12f);
                    voiceReady = true;
                    game.evaluateJavascript("window.dispatchEvent(new Event('courtvoicechange'))", null);
                    break;
                }
            }
        }));
        game.addJavascriptInterface(new CourtOutput(), "StarCourt");
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        game = new WebView(this);
        game.setBackgroundColor(0xff0b203b);
        game.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowContentAccess(false);
        // Packaged android_asset files remain available without filesystem access.
        settings.setAllowFileAccess(false);
        settings.setBlockNetworkLoads(true);
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !GAME.equals(request.getUrl().toString());
            }
        });
        setContentView(game);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        game.addJavascriptInterface(room, "StarRoom");
        initCourtAudio();
        game.loadUrl(GAME);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) return;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars != null) {
                bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        game.evaluateJavascript(
            "(() => {" +
            "if (window.leaveStarRoom?.()) return true;" +
            "const d = document.querySelector('#point37[open]') || " +
            "document.querySelector('dialog[open]:focus-within') || document.querySelector('dialog[open]');" +
            "if (d) {" +
            "  if (d.dispatchEvent(new Event('cancel',{cancelable:true}))) d.close();" +
            "  return true;" +
            "}" +
            "if (!document.getElementById('menuOverlay')?.hidden) return false;" +
            "document.getElementById(document.getElementById('overOverlay').hidden" +
            " ? 'battlePause' : 'resultHome').click();" +
            "return true;})()",
            handled -> { if (!"true".equals(handled)) finish(); });
    }

    @Override protected void onPause() {
        if (tts != null) tts.stop();
        game.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        game.onResume();
    }

    @Override protected void onDestroy() {
        room.stop();
        ((ViewGroup) game.getParent()).removeView(game);
        voiceReady = false;
        if (tts != null) { tts.shutdown(); tts = null; }
        game.destroy();
        super.onDestroy();
    }
}
