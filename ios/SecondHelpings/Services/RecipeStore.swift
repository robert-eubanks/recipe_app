import Foundation
import Observation

/// Who is signed in, and their recipes. The last download is kept on the
/// device, so the app opens at once and works without a connection.
@Observable
final class RecipeStore {
    private(set) var user: User?
    private(set) var recipes: [Recipe] = []
    private(set) var hasLoaded = false
    private(set) var isRefreshing = false
    /// Why the recipes on screen may be out of date.
    private(set) var notice: String?

    private static let userKey = "signedInUser"
    private static let cacheFile = URL.applicationSupportDirectory.appending(path: "recipes.json")

    init() {
        guard let saved = UserDefaults.standard.data(forKey: Self.userKey),
              let user = try? JSONDecoder().decode(User.self, from: saved) else { return }
        self.user = user
        if let data = try? Data(contentsOf: Self.cacheFile), let cached = try? Recipe.decodeList(from: data) {
            recipes = cached
            hasLoaded = true
        }
    }

    func signIn(identifier: String, password: String) async throws {
        let user = try await APIClient.signIn(identifier: identifier, password: password)
        UserDefaults.standard.set(try JSONEncoder().encode(user), forKey: Self.userKey)
        notice = nil
        self.user = user
    }

    func signOut() async {
        // Offline, the server can't be told, but this device still forgets everything.
        try? await APIClient.signOut()
        forgetEverything()
    }

    func refresh() async {
        guard let refreshingFor = user, !isRefreshing else { return }
        isRefreshing = true
        defer { isRefreshing = false }
        do {
            let data = try await APIClient.recipes()
            let fresh = try Recipe.decodeList(from: data)
            guard user == refreshingFor else { return } // signed out meanwhile
            recipes = fresh
            hasLoaded = true
            notice = nil
            try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
            try? data.write(to: Self.cacheFile, options: .atomic)
        } catch let error as APIError where error.status == 401 {
            guard user == refreshingFor else { return }
            forgetEverything()
            notice = "Please sign in again."
        } catch is CancellationError {
        } catch let error as URLError where error.code == .cancelled {
        } catch is URLError {
            notice = hasLoaded ? "Offline. Showing saved recipes." : "Can't reach the server. Check your connection."
        } catch let error as APIError {
            notice = error.message
        } catch {
            notice = "The recipes couldn't be read. The app may need an update."
        }
    }

    private func forgetEverything() {
        APIClient.clearCookies()
        PhotoLoader.clear()
        UserDefaults.standard.removeObject(forKey: Self.userKey)
        try? FileManager.default.removeItem(at: Self.cacheFile)
        user = nil
        recipes = []
        hasLoaded = false
        notice = nil
    }
}
