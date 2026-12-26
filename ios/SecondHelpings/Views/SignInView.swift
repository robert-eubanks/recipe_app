import SwiftUI

struct SignInView: View {
    @Environment(RecipeStore.self) private var store
    @State private var identifier = ""
    @State private var password = ""
    @State private var error: String?
    @State private var isSigningIn = false

    private var canSubmit: Bool { !identifier.isEmpty && !password.isEmpty && !isSigningIn }

    var body: some View {
        Form {
            Section {
                VStack(spacing: 8) {
                    Image(systemName: "fork.knife.circle.fill")
                        .font(.system(size: 64))
                        .foregroundStyle(.tint)
                        .accessibilityHidden(true)
                    Text("Second Helpings").font(.system(.largeTitle, design: .serif, weight: .bold))
                    Text("Our family recipes").foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)
                .listRowBackground(Color.clear)
            }
            Section {
                TextField("Username or email", text: $identifier)
                    .textContentType(.username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                SecureField("Password", text: $password)
                    .textContentType(.password)
                    .submitLabel(.go)
                    .onSubmit(signIn)
            } footer: {
                if let message = error ?? store.notice {
                    Text(message).foregroundStyle(.red)
                }
            }
            Section {
                Button(action: signIn) {
                    HStack {
                        Text("Sign in").bold()
                        if isSigningIn { ProgressView() }
                    }
                    .frame(maxWidth: .infinity)
                }
                .disabled(!canSubmit)
            } footer: {
                Text("Use the same account as the website. New accounts and password resets are handled there.")
            }
        }
        .frame(maxWidth: 520)
        .frame(maxWidth: .infinity)
        .background(Color(.systemGroupedBackground))
    }

    private func signIn() {
        guard canSubmit else { return }
        isSigningIn = true
        error = nil
        Task {
            defer { isSigningIn = false }
            do {
                try await store.signIn(identifier: identifier.trimmingCharacters(in: .whitespaces), password: password)
            } catch let failure as APIError {
                error = failure.message
            } catch is URLError {
                error = "Can't reach the server. Check your connection."
            } catch {
                self.error = "Something went wrong. Please try again."
            }
        }
    }
}
