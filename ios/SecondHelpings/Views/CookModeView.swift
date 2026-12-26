import SwiftUI

/// The recipe in large text for following at the counter: tick lines off, with
/// the screen kept on.
struct CookModeView: View {
    let recipe: Recipe
    @Binding var done: Set<String>
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    TwoColumns {
                        VStack(alignment: .leading, spacing: 12) {
                            SectionTitle("Ingredients")
                            if let servings = recipe.servings { Text("Yield: \(servings)").foregroundStyle(.secondary) }
                            checklist(recipe.ingredients, kind: "ingredient")
                        }
                    } trailing: {
                        VStack(alignment: .leading, spacing: 12) {
                            SectionTitle("Steps")
                            checklist(recipe.instructions, kind: "step")
                        }
                    }
                    if let tips = recipe.tips {
                        SectionTitle("Tips")
                        Text(tips)
                    }
                }
                .font(.title3)
                .padding()
            }
            .navigationTitle(recipe.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
    }

    private func checklist(_ lines: [Recipe.Line], kind: String) -> some View {
        let keys = Recipe.tickKeys(for: lines)
        return ForEach(Recipe.sections(of: lines)) { section in
            if let title = section.title { Text(title).font(.headline).padding(.top, 6) }
            ForEach(Array(section.lines.enumerated()), id: \.element.id) { index, line in
                row(key: "\(kind)|\(keys[line.id] ?? "")", label: kind == "step" ? "Step \(index + 1)" : nil, text: line.text)
            }
        }
    }

    private func row(key: String, label: String?, text: String) -> some View {
        let isDone = done.contains(key)
        return Button {
            if isDone { done.remove(key) } else { done.insert(key) }
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image(systemName: isDone ? "checkmark.circle.fill" : "circle").foregroundStyle(.tint)
                VStack(alignment: .leading, spacing: 2) {
                    if let label { Text(label).font(.subheadline.bold()) }
                    Text(text).strikethrough(isDone)
                }
                .foregroundStyle(isDone ? .secondary : .primary)
                Spacer(minLength: 0)
            }
            .multilineTextAlignment(.leading)
            .padding(.vertical, 4)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isDone ? .isSelected : [])
    }
}
