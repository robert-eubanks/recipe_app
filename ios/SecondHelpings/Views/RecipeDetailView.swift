import SwiftUI

struct RecipeDetailView: View {
    let recipe: Recipe
    @State private var isCooking = false
    /// Ticked lines, kept here so closing the cooking view by accident loses nothing.
    @State private var done: Set<String> = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                header
                facts
                if let description = recipe.description { Text(description) }
                TwoColumns {
                    ingredients
                } trailing: {
                    steps
                }
                extras
            }
            .padding()
            .frame(maxWidth: 1000)
            .frame(maxWidth: .infinity)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button("Start cooking") { isCooking = true }
            }
        }
        .fullScreenCover(isPresented: $isCooking) { CookModeView(recipe: recipe, done: $done) }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            if recipe.imagePath != nil {
                RecipePhoto(path: recipe.imagePath, maxPixels: 2000)
                    .frame(height: 280)
                    .clipShape(.rect(cornerRadius: 12))
                if let credit = recipe.imageCredit { Text(credit).font(.caption).foregroundStyle(.secondary) }
            }
            Text(recipe.title)
                .font(.system(.largeTitle, design: .serif, weight: .bold))
                .accessibilityAddTraits(.isHeader)
            if let subtitle = recipe.subtitle { Text(subtitle).font(.title3).foregroundStyle(.secondary) }
            if let author = recipe.author { Text("By \(author)").font(.subheadline) }
            if let owner = recipe.ownerUsername {
                Text("Added by \(owner)").font(.subheadline).foregroundStyle(.secondary)
            }
        }
    }

    private var facts: some View {
        let times = [("Ready in", recipe.totalTime), ("Prep", recipe.prepTime), ("Cook", recipe.cookTime)]
            .compactMap { label, value in value.map { (label, $0) } }
        return VStack(alignment: .leading, spacing: 6) {
            ForEach(times, id: \.0) { label, value in LabeledContent(label, value: value) }
            if let average = recipe.ratingAvg, let count = recipe.ratingCount {
                LabeledContent("Rating") {
                    Text("★ \(average, format: .number.precision(.fractionLength(1))) (\(count))")
                }
            }
            if !recipe.tags.isEmpty { LabeledContent("Tags", value: recipe.tags.joined(separator: ", ")) }
        }
        .frame(maxWidth: 420)
    }

    private var ingredients: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle("Ingredients")
            if let servings = recipe.servings { Text("Yield: \(servings)").foregroundStyle(.secondary) }
            ForEach(Recipe.sections(of: recipe.ingredients)) { section in
                if let title = section.title { Text(title).font(.headline).padding(.top, 6) }
                ForEach(section.lines) { Text($0.text) }
            }
        }
    }

    private var steps: some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionTitle("Preparation")
            ForEach(Recipe.sections(of: recipe.instructions)) { section in
                if let title = section.title { Text(title).font(.headline).padding(.top, 6) }
                ForEach(Array(section.lines.enumerated()), id: \.element.id) { index, line in
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Step \(index + 1)").font(.subheadline.bold()).foregroundStyle(.tint)
                        Text(line.text)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var extras: some View {
        if let tips = recipe.tips {
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle("Tips")
                Text(tips)
            }
        }
        if !recipe.nutrition.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                SectionTitle("Nutrition")
                ForEach(recipe.nutrition, id: \.label) { LabeledContent($0.label, value: $0.value) }
            }
            .frame(maxWidth: 420)
        }
        if let source = recipe.sourceURL {
            VStack(alignment: .leading, spacing: 8) {
                SectionTitle("Source")
                Link(source.host() ?? source.absoluteString, destination: source)
            }
        }
    }
}

struct SectionTitle: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text).font(.system(.title2, design: .serif, weight: .bold)).accessibilityAddTraits(.isHeader)
    }
}

/// Side by side when there is room (iPad, landscape), otherwise stacked.
struct TwoColumns<Leading: View, Trailing: View>: View {
    @ViewBuilder let leading: Leading
    @ViewBuilder let trailing: Trailing
    @State private var isWide = false

    var body: some View {
        let layout = isWide
            ? AnyLayout(HStackLayout(alignment: .top, spacing: 32))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 24))
        layout {
            leading.frame(maxWidth: .infinity, alignment: .leading)
            trailing.frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(maxWidth: .infinity)
        .onGeometryChange(for: Bool.self) { $0.size.width > 600 } action: { isWide = $0 }
    }
}
