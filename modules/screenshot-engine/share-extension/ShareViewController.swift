import UIKit
import UniformTypeIdentifiers

/// What people see after choosing this app in another app's share sheet. It only stores the images:
/// the app itself reads their text the next time it opens. iOS gives extensions little memory, so
/// they are copied one after the other and never decoded.
final class ShareViewController: UIViewController {
  private let spinner = UIActivityIndicatorView(style: .large)
  private let label = UILabel()

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    label.font = .preferredFont(forTextStyle: .headline)
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.textAlignment = .center
    label.text = "Adding to your library"
    spinner.startAnimating()
    let stack = UIStackView(arrangedSubviews: [spinner, label])
    stack.axis = .vertical
    stack.spacing = 16
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
      stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
    ])
    Task { await receive() }
  }

  private func receive() async {
    let image = UTType.image.identifier
    let providers = (extensionContext?.inputItems ?? [])
      .compactMap { ($0 as? NSExtensionItem)?.attachments }
      .flatMap { $0 }
      .filter { $0.hasItemConformingToTypeIdentifier(image) }
    var added = 0
    if let inbox = try? SharedInbox.directory() {
      for provider in providers where await save(provider, to: inbox) { added += 1 }
    }
    let failed = providers.count - added
    var text = added == 1 ? "1 image added. It stays on this device." : "\(added) images added. They stay on this device."
    if added == 0 { text = "This could not be added." }
    if added > 0, failed > 0 { text += " \(failed) could not be added." }
    spinner.stopAnimating()
    label.text = text
    UIAccessibility.post(notification: .announcement, argument: text)
    try? await Task.sleep(nanoseconds: 1_500_000_000)
    extensionContext?.completeRequest(returningItems: nil)
  }

  private func save(_ provider: NSItemProvider, to inbox: URL) async -> Bool {
    let type =
      provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .image) ?? false }
      ?? UTType.image.identifier
    let isCopied = await withCheckedContinuation { done in
      // The file is gone as soon as this block ends.
      _ = provider.loadFileRepresentation(forTypeIdentifier: type) { file, _ in
        guard let file else { return done.resume(returning: false) }
        let result: Void? = try? SharedInbox.add(to: inbox) {
          try FileManager.default.copyItem(at: file, to: $0)
        }
        done.resume(returning: result != nil)
      }
    }
    if isCopied || !provider.canLoadObject(ofClass: UIImage.self) { return isCopied }
    // Some apps, and the preview after taking a screenshot, share an image that is no file yet.
    return await withCheckedContinuation { done in
      _ = provider.loadObject(ofClass: UIImage.self) { object, _ in
        guard let data = (object as? UIImage)?.pngData() else { return done.resume(returning: false) }
        let result: Void? = try? SharedInbox.add(to: inbox) { try data.write(to: $0) }
        done.resume(returning: result != nil)
      }
    }
  }
}
