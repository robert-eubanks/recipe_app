import ImageIO
import UIKit

/// Downloads recipe photos, shrinks them to the size shown, and keeps them on
/// the device. A photo's file name changes whenever the photo does, so a saved
/// copy never goes stale.
nonisolated enum PhotoLoader {
    private static let session: URLSession = {
        let config = URLSessionConfiguration.default // shares the sign-in cookie
        config.urlCache = URLCache(
            memoryCapacity: 20_000_000, diskCapacity: 500_000_000,
            directory: URL.cachesDirectory.appending(path: "RecipePhotos"))
        config.requestCachePolicy = .returnCacheDataElseLoad
        return URLSession(configuration: config)
    }()

    static func clear() { session.configuration.urlCache?.removeAllCachedResponses() }

    /// Runs in its own task on purpose: moving between recipes cancels the
    /// view's task partway, which would otherwise leave the photo blank.
    static func image(path: String, maxPixels: CGFloat) async -> UIImage? {
        await Task.detached { await load(path: path, maxPixels: maxPixels) }.value
    }

    private static func load(path: String, maxPixels: CGFloat) async -> UIImage? {
        guard let url = APIClient.url(path),
              let (data, response) = try? await session.data(from: url),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map { UIImage(cgImage: $0) }
    }
}
