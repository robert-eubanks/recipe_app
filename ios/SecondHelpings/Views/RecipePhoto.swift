import SwiftUI

/// A recipe's photo, filling whatever frame it is given.
struct RecipePhoto: View {
    let path: String?
    let maxPixels: CGFloat
    /// The photo with the path it came from, so a changed path never shows the old photo.
    @State private var loaded: (path: String, image: UIImage)?

    var body: some View {
        Color(.secondarySystemFill)
            .overlay {
                if let loaded, loaded.path == path {
                    Image(uiImage: loaded.image).resizable().scaledToFill()
                } else {
                    Image(systemName: "fork.knife").foregroundStyle(.secondary)
                }
            }
            .clipped()
            .accessibilityHidden(true)
            .task(id: path) {
                guard let path, loaded?.path != path else { return }
                if let image = await PhotoLoader.image(path: path, maxPixels: maxPixels) { loaded = (path, image) }
            }
    }
}
