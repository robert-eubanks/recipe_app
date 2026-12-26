import Foundation

nonisolated struct User: Codable, Equatable, Sendable {
    let id: Int
    let username: String?
}

nonisolated struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
}

/// Talks to the same API as the website. The server signs people in with a
/// cookie, which URLSession stores and sends back by itself.
nonisolated enum APIClient {
    static let baseURL: URL = {
        #if DEBUG
        // To use a server on this Mac, add this launch argument to the scheme:
        //   -serverURL http://localhost:5000
        if let override = UserDefaults.standard.string(forKey: "serverURL"), let url = URL(string: override) {
            return url
        }
        #endif
        return URL(string: "https://eatme.fly.dev")!
    }()

    static func url(_ path: String) -> URL? { URL(string: path, relativeTo: baseURL)?.absoluteURL }

    static func signIn(identifier: String, password: String) async throws -> User {
        struct Reply: Decodable { let user: User }
        let body = try JSONEncoder().encode(["identifier": identifier, "password": password])
        return try JSONDecoder().decode(Reply.self, from: await send("POST", "/api/auth/login", body: body)).user
    }

    /// Forgets the sign-in on this device now, and returns the request that tells
    /// the server, which can take as long as it needs.
    static func signOutLocally() -> URLRequest? {
        guard let url = url("/api/auth/logout") else { return nil }
        let storage = HTTPCookieStorage.shared
        let cookies = storage.cookies(for: url) ?? []
        var request = URLRequest(url: url, timeoutInterval: 30)
        request.httpMethod = "POST"
        request.httpShouldHandleCookies = false // the reply must not touch a newer sign-in
        request.allHTTPHeaderFields = HTTPCookie.requestHeaderFields(with: cookies)
        cookies.forEach(storage.deleteCookie)
        return request
    }

    static func recipes() async throws -> Data { try await send("GET", "/api/recipes") }

    private static func send(_ method: String, _ path: String, body: Data? = nil) async throws -> Data {
        guard let url = url(path) else { throw URLError(.badURL) }
        var request = URLRequest(url: url, timeoutInterval: 30)
        request.httpMethod = method
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            struct Failure: Decodable { let error: String }
            let message = (try? JSONDecoder().decode(Failure.self, from: data))?.error
            throw APIError(status: status, message: message ?? "The server had a problem. Please try again.")
        }
        return data
    }
}
