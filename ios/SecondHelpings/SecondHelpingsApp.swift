import SwiftUI

@main
struct SecondHelpingsApp: App {
    @State private var store = RecipeStore()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            Group {
                if store.user == nil {
                    SignInView()
                } else {
                    LibraryView()
                }
            }
            .environment(store)
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { Task { await store.refresh() } }
            }
        }
    }
}
