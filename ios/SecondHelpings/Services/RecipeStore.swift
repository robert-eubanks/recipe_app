import Foundation
import Observation

/// Who is signed in, and their recipes. The last download is kept on the
/// device, so the app opens at once and works without a connection.
@Observable
final class RecipeStore {
    private(set) var user: User?
    private(set) var recipes: [Recipe] = []
    private(set) var hasLoaded = false
    /// The sign-in ran out. Saved recipes stay readable until they sign in again.
    private(set) var needsSignIn = false
    /// When recipes last arrived. Photos that failed to load try again after this.
    private(set) var lastRefresh: Date?
    private var refreshTask: Task<Void, Never>?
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
        let newUser = try await APIClient.signIn(identifier: identifier, password: password)
        cancelRefresh()
        if let user, user.id != newUser.id { forgetRecipes() }
        UserDefaults.standard.set(try JSONEncoder().encode(newUser), forKey: Self.userKey)
        user = newUser
        needsSignIn = false
        notice = nil
        Task { await refresh() }
    }

    func signOut() {
        let tellServer = APIClient.signOutLocally()
        cancelRefresh()
        forgetRecipes()
        UserDefaults.standard.removeObject(forKey: Self.userKey)
        user = nil
        needsSignIn = false
        notice = nil
        if let tellServer { Task { _ = try? await URLSession.shared.data(for: tellServer) } }
    }

    /// Callers share one download. It has its own task, so a view going away
    /// doesn't stop it, and signing out or in does.
    func refresh() async {
        guard user != nil else { return }
        let task = refreshTask ?? Task { await download() }
        refreshTask = task
        await task.value
    }

    private func cancelRefresh() {
        refreshTask?.cancel()
        refreshTask = nil
    }

    private func download() async {
        var fresh: Result<(Data, [Recipe]), Error>
        do {
            let data = try await APIClient.recipes()
            fresh = .success((data, try Recipe.decodeList(from: data)))
        } catch {
            fresh = .failure(error)
        }
        guard !Task.isCancelled else { return } // signed out, or in as someone else, meanwhile
        refreshTask = nil
        switch fresh {
        case .success(let (data, list)):
            recipes = list
            hasLoaded = true
            needsSignIn = false
            notice = nil
            lastRefresh = .now
            save(data)
        case .failure(let error as APIError) where error.status == 401:
            // Keep what's on screen: someone may be halfway through cooking.
            needsSignIn = true
            notice = nil
        case .failure(let error as APIError):
            notice = error.message
        case .failure(is URLError):
            notice = hasLoaded ? "Offline. Showing saved recipes." : "Can't reach the server. Check your connection."
        case .failure:
            notice = "The recipes couldn't be read. The app may need an update."
        }
    }

    private func save(_ data: Data) {
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        try? data.write(to: Self.cacheFile, options: .atomic)
        // Left out of backups, so a restore can't bring recipes back after signing out.
        var file = Self.cacheFile
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? file.setResourceValues(values)
    }

    private func forgetRecipes() {
        PhotoLoader.clear()
        try? FileManager.default.removeItem(at: Self.cacheFile)
        recipes = []
        hasLoaded = false
    }
}
