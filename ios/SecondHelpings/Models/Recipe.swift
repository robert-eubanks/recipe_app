import Foundation

/// A recipe as `GET /api/recipes` returns it. The list already includes the
/// ingredients and steps, so one request is enough to read everything offline.
nonisolated struct Recipe: Decodable, Identifiable, Hashable, Sendable {
    struct Line: Decodable, Identifiable, Hashable, Sendable {
        let id: Int
        let text: String
        let section: String?
    }

    /// A run of lines under one heading, such as "Cake" or "Icing".
    struct Section: Identifiable {
        let id: Int
        let title: String?
        let lines: [Line]
    }

    let id: Int
    let title: String
    let subtitle: String?
    let author: String?
    let description: String?
    let tips: String?
    let servings: String?
    let prepTime: String?
    let cookTime: String?
    let totalTime: String?
    let url: String?
    let imagePath: String?
    let imageCredit: String?
    let categoryName: String?
    let ownerUsername: String?
    let ratingAvg: Double?
    let ratingCount: Int?
    let cookCount: Int?
    let madeBeforeCount: Int?
    let iFavorited: Int?
    let nutritionCalories: String?
    let nutritionProtein: String?
    let nutritionFat: String?
    let nutritionCarbs: String?
    let nutritionFiber: String?
    let nutritionSugar: String?
    let nutritionSodium: String?
    let nutritionCholesterol: String?
    let ingredients: [Line]
    let instructions: [Line]
    let tags: [String]
}

nonisolated extension Recipe {
    static func decodeList(from data: Data) throws -> [Recipe] {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try decoder.decode([Recipe].self, from: data)
    }

    /// Same rule as the website: a dated cook, or a "We've made this" mark.
    var hasBeenCooked: Bool { (cookCount ?? 0) > 0 || (madeBeforeCount ?? 0) > 0 }
    var isFavorite: Bool { (iFavorited ?? 0) > 0 }
    var category: String { categoryName ?? "No category" }

    /// Only web links are opened, never other kinds of URL.
    var sourceURL: URL? {
        guard let url, let link = URL(string: url), ["http", "https"].contains(link.scheme?.lowercased()) else { return nil }
        return link
    }

    var nutrition: [(label: String, value: String)] {
        [("Calories", nutritionCalories), ("Protein", nutritionProtein), ("Fat", nutritionFat),
         ("Carbohydrates", nutritionCarbs), ("Fiber", nutritionFiber), ("Sugar", nutritionSugar),
         ("Sodium", nutritionSodium), ("Cholesterol", nutritionCholesterol)]
            .compactMap { label, value in value.flatMap { $0.isEmpty ? nil : (label, $0) } }
    }

    static func sections(of lines: [Line]) -> [Section] {
        var sections: [Section] = []
        for line in lines {
            if let last = sections.last, last.title == line.section {
                sections[sections.count - 1] = Section(id: last.id, title: last.title, lines: last.lines + [line])
            } else {
                sections.append(Section(id: line.id, title: line.section, lines: [line]))
            }
        }
        return sections
    }

    /// A key for ticking each line off, by line id. Saving an edit on the website
    /// gives every line a new id, so keys use the wording, which survives that.
    static func tickKeys(for lines: [Line]) -> [Line.ID: String] {
        var seen: [String: Int] = [:]
        var keys: [Line.ID: String] = [:]
        for line in lines {
            let wording = "\(line.section ?? "")|\(line.text)"
            seen[wording, default: 0] += 1
            keys[line.id] = "\(wording)|\(seen[wording]!)"
        }
        return keys
    }

    func matches(search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return true }
        let short = [title, subtitle, author, description, tips, categoryName].compactMap { $0 }
        return (short + tags + ingredients.map(\.text) + instructions.map(\.text))
            .contains { $0.localizedStandardContains(query) }
    }
}

nonisolated extension KeyedDecodingContainer {
    /// Used by every `String?` above. Older recipes hold blank text instead of
    /// nothing, which would show as a label with no value.
    func decodeIfPresent(_ type: String.Type, forKey key: Key) throws -> String? {
        guard contains(key), try !decodeNil(forKey: key) else { return nil }
        let text = try decode(String.self, forKey: key)
        return text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : text
    }
}

nonisolated enum CookedFilter: String, CaseIterable, Identifiable {
    case cooked, uncooked, all

    var id: Self { self }
    var label: String {
        switch self {
        case .cooked: "Cooked"
        case .uncooked: "Not cooked yet"
        case .all: "All"
        }
    }

    func includes(_ recipe: Recipe) -> Bool {
        switch self {
        case .cooked: recipe.hasBeenCooked
        case .uncooked: !recipe.hasBeenCooked
        case .all: true
        }
    }
}

/// A heading in the index with the recipes under it.
nonisolated struct RecipeGroup: Identifiable {
    let name: String
    let recipes: [Recipe]
    var id: String { name }
}

/// Sorts and groups like the website's Index page: case and accents are
/// ignored, and "2 Bean Soup" comes before "10 Layer Cake".
nonisolated extension [Recipe] {
    func sortedByTitle() -> [Recipe] {
        sorted {
            switch $0.title.localizedStandardCompare($1.title) {
            case .orderedAscending: true
            case .orderedDescending: false
            case .orderedSame: $0.id < $1.id
            }
        }
    }

    /// "#" (numbers and symbols) first, then A to Z.
    func groupedByLetter() -> [RecipeGroup] {
        Dictionary(grouping: sortedByTitle(), by: \.indexLetter)
            .map { RecipeGroup(name: $0.key, recipes: $0.value) }
            .sorted { $0.name < $1.name } // "#" sorts before the letters
    }

    /// Categories A to Z, then recipes without one.
    func groupedByCategory() -> [RecipeGroup] {
        let named = Dictionary(grouping: sortedByTitle().filter { $0.categoryName != nil }, by: \.category)
            .map { RecipeGroup(name: $0.key, recipes: $0.value) }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        let loose = sortedByTitle().filter { $0.categoryName == nil }
        return loose.isEmpty ? named : named + [RecipeGroup(name: loose[0].category, recipes: loose)]
    }
}

nonisolated extension Recipe {
    var indexLetter: String {
        let first = title.trimmingCharacters(in: .whitespaces).prefix(1)
            .folding(options: .diacriticInsensitive, locale: nil).uppercased()
        return first.range(of: "^[A-Z]", options: .regularExpression) == nil ? "#" : String(first.prefix(1))
    }
}
