package se.hoppapa.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Ljudmixning: medan guiden pratar sänks musik från andra appar (Spotify m.fl.), och höjs igen efteråt.
 *
 * WebView begär ingen ljudfokus själv, så utan den här modulen spelar guiden och musiken lika högt samtidigt.
 * duck() ber om tillfällig fokus som andra appar får sänka sig för (AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK),
 * release() lämnar tillbaka den. Webbappen anropar dem när en berättelse börjar och slutar (tools/js/main.js, mixBegin/mixEnd).
 */
@CapacitorPlugin(name = "AudioMix")
public class AudioMixPlugin extends Plugin {

    private AudioManager am;
    private AudioFocusRequest req;
    private boolean held = false;

    @Override
    public void load() {
        am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
        req = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(attrs)
            .setWillPauseWhenDucked(false)
            .setOnAudioFocusChangeListener(change -> { if (change == AudioManager.AUDIOFOCUS_LOSS) held = false; })
            .build();
    }

    @PluginMethod
    public void duck(PluginCall call) {
        JSObject ret = new JSObject();
        if (am == null) { ret.put("ok", false); call.resolve(ret); return; }
        if (!held) held = am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        ret.put("ok", held);
        ret.put("other", am.isMusicActive());
        call.resolve(ret);
    }

    @PluginMethod
    public void release(PluginCall call) {
        if (am != null && held) am.abandonAudioFocusRequest(req);
        held = false;
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (am != null && held) am.abandonAudioFocusRequest(req);
        held = false;
    }
}
