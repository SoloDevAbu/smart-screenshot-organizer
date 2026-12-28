import UIKit

/// Covers the app whenever it is not in use, while the vault is on screen. This keeps pictures and
/// the recovery code out of the app switcher, and out of the picture of the app that iOS saves.
@MainActor
final class PrivacyCover {
  static let shared = PrivacyCover()

  var isEnabled = false {
    didSet { if !isEnabled { uncover() } }
  }

  private var cover: UIView?

  private init() {
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(coverApp), name: UIApplication.willResignActiveNotification,
      object: nil)
    center.addObserver(
      self, selector: #selector(uncover), name: UIApplication.didBecomeActiveNotification,
      object: nil)
  }

  @objc private func coverApp() {
    guard isEnabled, cover == nil,
      let window = UIApplication.shared.connectedScenes
        .compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first
    else { return }
    let view = UIView(frame: window.bounds)
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.backgroundColor = .systemBackground
    window.addSubview(view)
    cover = view
  }

  @objc private func uncover() {
    cover?.removeFromSuperview()
    cover = nil
  }
}
