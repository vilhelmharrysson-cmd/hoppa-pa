import Capacitor

/// Registrerar appens egna moduler (se AudioMixPlugin.swift).
/// I Main.storyboard: välj vykontrollern och sätt Custom Class till HoppaViewController (Module: App).
class HoppaViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AudioMixPlugin())
    }
}
