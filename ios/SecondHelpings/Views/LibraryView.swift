import SwiftUI

/// The recipe list, with the chosen recipe beside it on iPad and on top of it
/// on iPhone.
struct LibraryView: View {
    /// The photo list, or the website's index: by letter or by category.
    private enum Layout: String, CaseIterable, Identifiable {
        case recipes = "Recipes", index = "Index", categories = "Categories"
        var id: Self { self }
    }

    @Environment(RecipeStore.self) private var store
    @AppStorage("cookedFilter") private var cookedFilter = CookedFilter.cooked
    @AppStorage("libraryLayout") private var layout = Layout.recipes
    @State private var category: String?
    @State private var favoritesOnly = false
    @State private var search = ""
    @State private var selection: Recipe.ID?
    @State private var confirmingSignOut = false
    @State private var signingInAgain = false

    private var categories: [String] { Set(store.recipes.map(\.category)).sorted() }

    private var isSearching: Bool { !search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private var shown: [Recipe] {
        store.recipes.filter {
            // Like the website, a search looks through everything: leaving
            // some out would look as if those recipes don't exist.
            (isSearching || cookedFilter.includes($0))
                && (category == nil || $0.category == category)
                && (!favoritesOnly || $0.isFavorite)
                && $0.matches(search: search)
        }
    }

    var body: some View {
        NavigationSplitView {
            list
                .navigationTitle("Recipes")
                .searchable(text: $search, prompt: "Title, ingredient or tag")
                .refreshable { await store.refresh() }
                .toolbar { toolbar }
        } detail: {
            if let recipe = store.recipes.first(where: { $0.id == selection }) {
                RecipeDetailView(recipe: recipe).id(recipe.id)
            } else {
                ContentUnavailableView("Choose a recipe", systemImage: "fork.knife")
            }
        }
        .task { await store.refresh() }
        .confirmationDialog("Sign out of Second Helpings?", isPresented: $confirmingSignOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { store.signOut() }
        } message: {
            Text("Saved recipes are removed from this device.")
        }
        .sheet(isPresented: $signingInAgain) {
            NavigationStack {
                SignInView().toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { signingInAgain = false } }
                }
            }
        }
        .onChange(of: store.needsSignIn) { _, needed in if !needed { signingInAgain = false } }
    }

    private var isNarrowed: Bool { category != nil || favoritesOnly }

    private func clearFilters() {
        category = nil
        favoritesOnly = false
    }

    /// What the list is narrowed to: a full-width bar each, tapped anywhere to clear it.
    @ViewBuilder
    private var activeFilters: some View {
        if let category {
            clearBar(category, hint: "Clear category") { self.category = nil }
        }
        if favoritesOnly {
            clearBar("My favorites", hint: "Clear favorites") { favoritesOnly = false }
        }
    }

    private func clearBar(_ title: String, hint: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Text(title).bold()
                Spacer()
                Text("Clear")
                Image(systemName: "xmark.circle.fill")
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .foregroundStyle(.white)
            .background(Color(red: 0.61, green: 0.29, blue: 0.24), in: .rect(cornerRadius: 12))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(hint): \(title)")
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 4, trailing: 0))
        .listRowSeparator(.hidden)
    }

    /// On the list itself, with the count, so it's plain when recipes are hidden.
    private var cookedPicker: some View {
        Picker(selection: $cookedFilter) {
            ForEach(CookedFilter.allCases) { Text($0.label).tag($0) }
        } label: {
            Text("Showing \(shown.count) of \(store.recipes.count)").foregroundStyle(.secondary)
        }
        .pickerStyle(.menu)
        .font(.subheadline)
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 0, trailing: 0))
        .listRowSeparator(.hidden)
        .selectionDisabled()
    }

    private var list: some View {
        List(selection: $selection) {
            if store.needsSignIn {
                Button("Sign in again to update your recipes", systemImage: "person.crop.circle.badge.exclamationmark") {
                    signingInAgain = true
                }
            }
            if let notice = store.notice {
                Label(notice, systemImage: "wifi.exclamationmark")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            if store.hasLoaded {
                Picker("View", selection: $layout) {
                    ForEach(Layout.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
                .listRowSeparator(.hidden)
                .selectionDisabled()
                if isNarrowed { activeFilters }
                if !isSearching { cookedPicker }
            }
            switch layout {
            case .recipes:
                ForEach(shown.sortedByTitle()) { RecipeRow(recipe: $0).tag($0.id) }
            case .index:
                ForEach(shown.groupedByLetter()) { group in
                    IndexSection(title: group.name, recipes: group.recipes, showsCategory: true)
                        .jumpLabel(group.name)
                }
            case .categories:
                ForEach(shown.groupedByCategory()) { group in
                    IndexSection(title: "\(group.name) (\(group.recipes.count))", recipes: group.recipes, showsCategory: false)
                }
            }
        }
        .overlay {
            if !store.hasLoaded {
                if store.notice == nil, !store.needsSignIn { ProgressView("Loading recipes…") }
            } else if shown.isEmpty {
                ContentUnavailableView {
                    Label("No recipes found", systemImage: "magnifyingglass")
                } description: {
                    Text(isSearching || cookedFilter == .all ? "Try a different search or filter."
                         : "Only “\(cookedFilter.label)” recipes are showing.")
                } actions: {
                    if isNarrowed { Button("Clear filters", action: clearFilters) }
                    if !isSearching, cookedFilter != .all { Button("Show all recipes") { cookedFilter = .all } }
                }
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Menu("Filter", systemImage: category == nil && !favoritesOnly
                 ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill") {
                Toggle("My favorites", systemImage: "heart", isOn: $favoritesOnly)
                Picker("Category", selection: $category) {
                    Text("All categories").tag(String?.none)
                    ForEach(categories, id: \.self) { Text($0).tag(String?.some($0)) }
                }
                .pickerStyle(.menu)
                if isNarrowed {
                    Button("Clear filters", systemImage: "xmark.circle", action: clearFilters)
                }
            }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Menu("Account", systemImage: "person.crop.circle") {
                Section(store.user?.username ?? "") {
                    Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                        confirmingSignOut = true
                    }
                }
            }
        }
    }
}

private struct RecipeRow: View {
    let recipe: Recipe

    var body: some View {
        HStack(spacing: 12) {
            RecipePhoto(path: recipe.imagePath, maxPixels: 200)
                .frame(width: 60, height: 60)
                .clipShape(.rect(cornerRadius: 8))
            VStack(alignment: .leading, spacing: 2) {
                Text(recipe.title).font(.headline)
                Text(recipe.category).font(.subheadline).foregroundStyle(.secondary)
                if let average = recipe.ratingAvg {
                    Text("★ \(average, format: .number.precision(.fractionLength(1)))")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .accessibilityLabel("Rated \(average, format: .number.precision(.fractionLength(1))) out of 5")
                }
            }
            Spacer(minLength: 0)
            if recipe.isFavorite {
                Image(systemName: "heart.fill").foregroundStyle(.primary).accessibilityLabel("Favorite")
            }
        }
    }
}

/// One heading of the index with its recipe names.
private struct IndexSection: View {
    let title: String
    let recipes: [Recipe]
    let showsCategory: Bool

    var body: some View {
        Section(title) {
            ForEach(recipes) { recipe in
                VStack(alignment: .leading, spacing: 2) {
                    Text(recipe.title)
                    if showsCategory {
                        Text(recipe.category).font(.caption).foregroundStyle(.secondary)
                    }
                }
                .tag(recipe.id)
            }
        }
    }
}

private extension View {
    /// Adds a letter to the strip down the side for jumping (iOS 26 and later).
    @ViewBuilder
    func jumpLabel(_ letter: String) -> some View {
        if #available(iOS 26, *) { sectionIndexLabel(letter) } else { self }
    }
}
