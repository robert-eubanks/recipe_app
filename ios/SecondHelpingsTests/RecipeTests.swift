import Foundation
import Testing
@testable import SecondHelpings

struct RecipeTests {
    private func recipe(_ extra: String = "") throws -> Recipe {
        let json = """
        [{"id": 1, "title": "Carrot Cake", "category_name": null, "owned_by_me": null, "can_edit": true,
          "ingredients": [{"id": 1, "text": "2 cups flour", "section": "Cake"},
                          {"id": 2, "text": "3 eggs", "section": "Cake"},
                          {"id": 3, "text": "Cream cheese", "section": "Icing"}],
          "instructions": [], "tags": ["Dessert"]\(extra)}]
        """
        return try #require(try Recipe.decodeList(from: Data(json.utf8)).first)
    }

    @Test func decodesARecipeWithMissingDetails() throws {
        let recipe = try recipe()
        #expect(recipe.title == "Carrot Cake")
        #expect(recipe.category == "No category")
        #expect(!recipe.hasBeenCooked)
    }

    @Test func groupsLinesUnderTheirHeadings() throws {
        let sections = Recipe.sections(of: try recipe().ingredients)
        #expect(sections.map(\.title) == ["Cake", "Icing"])
        #expect(sections.map(\.lines.count) == [2, 1])
    }

    @Test func cookedMeansADatedCookOrAMadeBeforeMark() throws {
        #expect(try recipe(#", "cook_count": 2"#).hasBeenCooked)
        #expect(try recipe(#", "made_before_count": 1"#).hasBeenCooked)
        #expect(CookedFilter.uncooked.includes(try recipe()))
    }

    @Test func searchLooksInIngredientsAndTags() throws {
        let recipe = try recipe()
        #expect(recipe.matches(search: "CREAM"))
        #expect(recipe.matches(search: "dessert"))
        #expect(!recipe.matches(search: "salmon"))
    }

    @Test func onlyWebLinksCanBeOpened() throws {
        #expect(try recipe(#", "url": "https://example.com/cake""#).sourceURL != nil)
        #expect(try recipe(#", "url": "javascript:alert(1)""#).sourceURL == nil)
    }

    @Test func indexGroupsLikeTheWebsite() throws {
        let titles = ["banana bread", "Éclairs", "10 Layer Cake", "Apple Pie", "2 Bean Soup", "Eggs"]
        let json = titles.enumerated().map { i, title in
            let category = i == 0 ? "null" : i == 3 ? "\"Pies\"" : "\"Baking\""
            return "{\"id\": \(i), \"title\": \"\(title)\", \"category_name\": \(category), \"ingredients\": [], \"instructions\": [], \"tags\": []}"
        }.joined(separator: ",")
        let recipes = try Recipe.decodeList(from: Data("[\(json)]".utf8))
        let letters = recipes.groupedByLetter()
        #expect(letters.map(\.name) == ["#", "A", "B", "E"])
        #expect(letters[0].recipes.map(\.title) == ["2 Bean Soup", "10 Layer Cake"])
        #expect(letters[3].recipes.map(\.title) == ["Éclairs", "Eggs"])
        #expect(recipes.groupedByCategory().map(\.name) == ["Baking", "Pies", "No category"])
    }

    @Test func blankDetailsCountAsMissing() throws {
        let recipe = try recipe(#", "author": "", "servings": "  ", "subtitle": "Moist", "tips": null"#)
        #expect(recipe.author == nil)
        #expect(recipe.servings == nil)
        #expect(recipe.subtitle == "Moist")
        #expect(recipe.tips == nil)
    }

    @Test func ticksSurviveAnEditOnTheWebsite() {
        func line(_ id: Int, _ text: String) -> Recipe.Line { .init(id: id, text: text, section: nil) }
        let before = Recipe.tickKeys(for: [line(1, "Salt"), line(2, "Flour"), line(3, "Salt")])
        let after = Recipe.tickKeys(for: [line(11, "Salt"), line(12, "Rye flour"), line(13, "Salt")])
        #expect(before[1] == after[11])
        #expect(before[3] == after[13])
        #expect(before[1] != before[3])
        #expect(before[2] != after[12])
    }
}
