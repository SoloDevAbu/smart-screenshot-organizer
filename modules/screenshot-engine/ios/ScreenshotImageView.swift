import ExpoModulesCore
import Photos

/// Shows one image. As a thumbnail it uses the small copy that iOS itself keeps, fills the view and
/// starts at the top of the image. With `maxPixels` it shows the whole image, up to that size.
final class ScreenshotImageView: ExpoView {
  private struct Request: Equatable {
    let uri: String
    let version: Double
    let maxPixels: Double
    /// Nil for the whole image.
    let size: CGSize?
  }

  var uri = ""
  /// Changes when the image itself was edited.
  var version = 0.0
  /// 0 shows a thumbnail.
  var maxPixels = 0.0
  let onShow = EventDispatcher()
  let onFail = EventDispatcher()

  /// Clips the image. React Native masks an image view that is directly inside its own view to the
  /// size it has at first, which is nothing, so the image would stay invisible.
  private let frameView = UIView()
  private let imageView = UIImageView()
  private var requested: Request?
  private var loader: ImageLoader?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    frameView.clipsToBounds = true
    frameView.addSubview(imageView)
    addSubview(frameView)
  }

  func update() {
    guard window != nil, bounds.width > 0, bounds.height > 0, !uri.isEmpty else { return }
    let request = Request(
      uri: uri, version: version, maxPixels: maxPixels, size: maxPixels > 0 ? nil : bounds.size)
    if request == requested { return }
    loader?.cancel()
    // List rows are reused. Do not show the previous image under the new one's name.
    if requested?.uri != uri { imageView.image = nil }
    requested = request
    let next = ImageLoader { [weak self] image in
      guard let self else { return }
      if let image {
        self.imageView.image = image
        self.placeImage()
        if self.maxPixels > 0 { self.onShow([:]) }
      } else if self.imageView.image == nil {
        self.onFail([:])
      }
    }
    loader = next
    let scale = window?.screen.scale ?? 2
    let pixels = CGSize(width: bounds.width * scale, height: bounds.height * scale)
    next.start(uri: uri, maxPixels: maxPixels, thumbnail: pixels)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    frameView.frame = bounds
    placeImage()
    update()
  }

  /// Frees the image as soon as the view is off screen.
  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      loader?.cancel()
      loader = nil
      requested = nil
      imageView.image = nil
    } else {
      update()
    }
  }

  private func placeImage() {
    guard let size = imageView.image?.size, size.width > 0, size.height > 0 else { return }
    let isWhole = maxPixels > 0
    let fit = (bounds.width / size.width, bounds.height / size.height)
    let scale = isWhole ? min(fit.0, fit.1) : max(fit.0, fit.1)
    let shown = CGSize(width: size.width * scale, height: size.height * scale)
    imageView.frame = CGRect(
      x: (bounds.width - shown.width) / 2, y: isWhole ? (bounds.height - shown.height) / 2 : 0,
      width: shown.width, height: shown.height)
  }
}

/// Loads one image off the main thread and answers on it. A thumbnail can arrive twice: first a
/// rough one, then a sharp one. The answer is nil when there is no image.
private final class ImageLoader {
  private static let queue = DispatchQueue(label: "screenshot-images", qos: .userInitiated)

  private let onImage: (UIImage?) -> Void
  /// Only used on the main thread.
  private var isCancelled = false
  /// Only used on `queue`.
  private var requestID: PHImageRequestID?
  private var isStopped = false

  init(onImage: @escaping (UIImage?) -> Void) {
    self.onImage = onImage
  }

  func cancel() {
    isCancelled = true
    Self.queue.async { [self] in
      isStopped = true
      if let requestID { PHImageManager.default().cancelImageRequest(requestID) }
    }
  }

  func start(uri: String, maxPixels: Double, thumbnail: CGSize) {
    Self.queue.async { [self] in
      if isStopped { return }
      let isPhoto = uri.hasPrefix(PhotoLibrary.scheme)
      // Reading the file is quicker than a request, which has to wait for the photo service.
      if maxPixels > 0 || !isPhoto {
        let pixels = maxPixels > 0 ? maxPixels : 2 * thumbnail.width * thumbnail.height
        let image = try? ImageProcessor.decode(uri: uri, maxPixels: pixels, maxTallPixels: pixels)
        if let image { return answer(UIImage(cgImage: image.image)) }
      }
      // Thumbnails, and whole images that are only in iCloud.
      guard isPhoto, let asset = PhotoLibrary.asset(uri: uri) else { return answer(nil) }
      request(asset, maxPixels: maxPixels, thumbnail: thumbnail)
    }
  }

  private func request(_ asset: PHAsset, maxPixels: Double, thumbnail: CGSize) {
    let isWhole = maxPixels > 0
    let options = PHImageRequestOptions()
    options.resizeMode = .fast
    options.deliveryMode = isWhole ? .highQualityFormat : .opportunistic
    // Only an image that the person opened is fetched, by iOS itself, from their own iCloud.
    options.isNetworkAccessAllowed = isWhole
    var size = thumbnail
    if isWhole {
      let (width, height) = (Double(asset.pixelWidth), Double(asset.pixelHeight))
      let scale = min(1, (maxPixels / max(1, width * height)).squareRoot())
      size = CGSize(width: (width * scale).rounded(), height: (height * scale).rounded())
    }
    requestID = PHImageManager.default().requestImage(
      for: asset, targetSize: size, contentMode: isWhole ? .aspectFit : .aspectFill,
      options: options
    ) { [self] image, info in
      if info?[PHImageCancelledKey] as? Bool ?? false { return }
      answer(image)
    }
  }

  private func answer(_ image: UIImage?) {
    DispatchQueue.main.async { [self] in
      if !isCancelled { onImage(image) }
    }
  }
}
