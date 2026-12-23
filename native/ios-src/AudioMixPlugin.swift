import AVFoundation
import Capacitor

/// Ljudmixning: guiden avbryter inte musik från andra appar (Spotify m.fl.). Musiken sänks
/// medan guiden pratar och höjs igen efteråt.
///
/// Vid start sätts ljudsessionen till .playback med .mixWithOthers, så att appens ljud inte pausar musiken.
/// duck() byter till .duckOthers medan en berättelse spelas, och release() avaktiverar sessionen med
/// .notifyOthersOnDeactivation, så att musiken går upp igen. Webbappen anropar dem (tools/js/main.js, mixBegin/mixEnd).
@objc(AudioMixPlugin)
public class AudioMixPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AudioMixPlugin"
    public let jsName = "AudioMix"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "duck", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "release", returnType: CAPPluginReturnPromise)
    ]
    private var ducking = false

    override public func load() {
        mixQuietly()
    }

    private func mixQuietly() {
        let s = AVAudioSession.sharedInstance()
        try? s.setCategory(.playback, mode: .spokenAudio, options: [.mixWithOthers])
        try? s.setActive(true)
    }

    @objc func duck(_ call: CAPPluginCall) {
        let s = AVAudioSession.sharedInstance()
        let other = s.isOtherAudioPlaying
        do {
            // .interruptSpokenAudioAndMixWithOthers: en podcast pausas, musik sänks
            try s.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
            try s.setActive(true)
            ducking = true
            call.resolve(["ok": true, "other": other])
        } catch {
            call.resolve(["ok": false, "other": other])
        }
    }

    @objc func release(_ call: CAPPluginCall) {
        guard ducking else { call.resolve(); return }
        ducking = false
        let s = AVAudioSession.sharedInstance()
        // sänkningen släpper först när sessionen avaktiveras, sedan blir den aktiv igen men utan att sänka
        try? s.setActive(false, options: .notifyOthersOnDeactivation)
        mixQuietly()
        call.resolve()
    }
}
