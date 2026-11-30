import React, { useState, useEffect, useRef, useContext } from 'react';
import axios from 'axios';
import './App.css';
import RecipeGrid from './components/RecipeGrid';
import RecipeDetail from './components/RecipeDetail';
import RecipeForm from './components/RecipeForm';
import ImportRecipe from './components/ImportRecipe';
import SearchBar from './components/SearchBar';
import { AuthContext } from './components/AuthGate';
import AddCategory from './components/AddCategory';
import ChangePassword from './components/ChangePassword';
import AdminPanel from './components/AdminPanel';
import { describeError } from './utils/errors';

const RECENT_COUNT = 10;
const NEW_WINDOW_MONTHS = 2;

// created_at is a UTC "YYYY-MM-DD HH:MM:SS" string from SQLite
const addedAt = (recipe) => new Date(`${recipe.created_at.replace(' ', 'T')}Z`);
const byNewest = (a, b) => addedAt(b) - addedAt(a) || b.id - a.id;

function isRecentlyAdded(recipe) {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - NEW_WINDOW_MONTHS);
  return addedAt(recipe) >= cutoff;
}

function App() {
  const { user, logout } = useContext(AuthContext);
  const [recipes, setRecipes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedRecipe, setSelectedRecipe] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [searchResults, setSearchResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [view, setView] = useState({ type: 'recent' });
  const [searchKey, setSearchKey] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);
  const [panel, setPanel] = useState(null); // null | 'password' | 'admin'

  // Fetch all recipes on mount
  useEffect(() => {
    loadRecipes();
    loadCategories();
  }, []);

  // Close the gear and account menus on any click outside them
  useEffect(() => {
    if (!menuOpen && !accountOpen) return undefined;
    const close = (e) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
      if (accountOpen && accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen, accountOpen]);

  const loadRecipes = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/recipes');
      setRecipes(response.data);
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't load recipes"));
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadCategories = async () => {
    try {
      const response = await axios.get('/api/categories');
      setCategories(response.data);
    } catch (err) {
      console.error('Failed to load categories', err);
    }
  };

  // Throws on failure so AddCategory can show the reason next to its input.
  const handleAddCategory = async (name) => {
    await axios.post('/api/categories', { name });
    await loadCategories();
  };

  const handleSearch = async (query) => {
    if (!query.trim()) {
      setSearchResults(null);
      return;
    }

    try {
      setLoading(true);
      const response = await axios.get('/api/search', {
        params: { q: query }
      });
      setSearchResults(response.data);
      setPanel(null);
      setSelectedRecipe(null);
      setShowForm(false);
      setShowImport(false);
      setError(null);
    } catch (err) {
      setError(describeError(err, 'Search failed'));
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleClearSearch = () => {
    setSearchResults(null);
  };

  const handleSelectRecipe = (recipe) => {
    setPanel(null);
    setSelectedRecipe(recipe);
    setShowForm(false);
    setShowImport(false);
  };

  const uploadPhoto = async (recipeId, photoFile, imageCredit) => {
    const fd = new FormData();
    fd.append('photo', photoFile);
    if (imageCredit) fd.append('image_credit', imageCredit);
    await axios.post(`/api/recipes/${recipeId}/photo`, fd);
  };

  // The recipe and its photo are separate requests. If the recipe saved but the
  // photo didn't, say exactly that so nobody retries and creates a duplicate.
  const photoFailureMessage = (err) => describeError(err, 'Recipe saved, but its photo was not added');

  const handleAddRecipe = async (recipeData, photoFile) => {
    let res;
    try {
      res = await axios.post('/api/recipes', recipeData);
    } catch (err) {
      setError(describeError(err, "Couldn't add recipe"));
      console.error(err);
      return;
    }
    let photoError = null;
    if (photoFile) {
      try {
        await uploadPhoto(res.data.id, photoFile, recipeData.image_credit);
      } catch (err) {
        photoError = photoFailureMessage(err);
        console.error(err);
      }
    }
    setShowForm(false);
    await loadRecipes();
    setError(photoError);
  };

  const handleImportedRecipe = async (recipeData, photoFile, sourceImage) => {
    let res;
    try {
      res = await axios.post('/api/recipes', recipeData);
    } catch (err) {
      setError(describeError(err, "Couldn't save imported recipe"));
      console.error(err);
      return;
    }
    let photoError = null;
    try {
      if (photoFile) {
        await uploadPhoto(res.data.id, photoFile, recipeData.image_credit);
      } else if (sourceImage?.url) {
        await axios.post(`/api/recipes/${res.data.id}/photo-from-url`, {
          url: sourceImage.url,
          credit: recipeData.image_credit || sourceImage.credit,
        });
      }
    } catch (err) {
      photoError = photoFailureMessage(err);
      console.error(err);
    }
    setShowImport(false);
    await loadRecipes();
    setError(photoError);
  };

  const handleUpdateRecipe = async (recipeData, photoFile) => {
    try {
      await axios.put(`/api/recipes/${selectedRecipe.id}`, recipeData);
    } catch (err) {
      setError(describeError(err, "Couldn't update recipe"));
      console.error(err);
      return;
    }
    let photoError = null;
    if (photoFile) {
      try {
        await uploadPhoto(selectedRecipe.id, photoFile, recipeData.image_credit);
      } catch (err) {
        photoError = describeError(err, 'Recipe updated, but its photo was not changed');
        console.error(err);
      }
    }
    try {
      // Stay on this recipe after saving, with its freshly-saved data — PUT
      // itself doesn't return the updated recipe, so re-fetch it.
      const refreshed = await axios.get(`/api/recipes/${selectedRecipe.id}`);
      setSelectedRecipe(refreshed.data);
      await loadRecipes();
      setError(photoError);
    } catch (err) {
      setError(describeError(err, 'Recipe updated, but it could not be reloaded'));
      console.error(err);
    }
  };

  const handleRateRecipe = async (recipeId, rating) => {
    try {
      await axios.put(`/api/recipes/${recipeId}/rating`, { rating });
      setSelectedRecipe((prev) => (prev && prev.id === recipeId ? { ...prev, rating: rating || null } : prev));
      setRecipes((prev) => prev.map((r) => (r.id === recipeId ? { ...r, rating: rating || null } : r)));
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't save rating"));
      console.error(err);
    }
  };

  // Throws on failure so the note editor can show the reason and keep the text.
  // Returns the saved (trimmed, or null if cleared) notes.
  const handleSaveNotes = async (recipeId, notes) => {
    const res = await axios.put(`/api/recipes/${recipeId}/notes`, { notes });
    const saved = res.data.notes;
    setSelectedRecipe((prev) => (prev && prev.id === recipeId ? { ...prev, notes: saved } : prev));
    setRecipes((prev) => prev.map((r) => (r.id === recipeId ? { ...r, notes: saved } : r)));
    return saved;
  };

  const handleDeleteRecipe = async (recipeId) => {
    if (window.confirm('Are you sure you want to delete this recipe?')) {
      try {
        await axios.delete(`/api/recipes/${recipeId}`);
        setSelectedRecipe(null);
        loadRecipes();
        setError(null);
      } catch (err) {
        setError(describeError(err, "Couldn't delete recipe"));
        console.error(err);
      }
    }
  };

  // Switch the main pane to a browse view (recent / category / new & uncooked)
  // and drop anything else that was covering it.
  const openPanel = (name) => {
    setAccountOpen(false);
    setSelectedRecipe(null);
    setShowForm(false);
    setShowImport(false);
    setPanel(name);
  };

  const goToView = (nextView) => {
    setView(nextView);
    setPanel(null);
    setSelectedRecipe(null);
    setShowForm(false);
    setShowImport(false);
    setSearchResults(null);
    setSearchKey((k) => k + 1); // remounts SearchBar to reset its text
  };

  const openForm = (which) => {
    setMenuOpen(false);
    setPanel(null);
    setSelectedRecipe(null);
    setShowForm(which === 'add');
    setShowImport(which === 'import');
  };

  const { heading, gridRecipes, emptyMessage } = browseContent();

  function browseContent() {
    if (searchResults !== null) {
      return {
        heading: `Search results (${searchResults.length})`,
        gridRecipes: searchResults,
        emptyMessage: 'No recipes match your search',
      };
    }
    if (view.type === 'category') {
      const name = categories.find((c) => c.id === view.categoryId)?.name || 'Category';
      return {
        heading: name,
        gridRecipes: recipes.filter((r) => r.category_id === view.categoryId),
        emptyMessage: 'No recipes in this category yet',
      };
    }
    if (view.type === 'new-uncooked') {
      return {
        heading: `Added in the last ${NEW_WINDOW_MONTHS} months, not yet cooked`,
        gridRecipes: recipes.filter((r) => isRecentlyAdded(r) && !r.cook_count),
        emptyMessage: 'Nothing new waiting to be cooked',
      };
    }
    return {
      heading: 'Recently added',
      gridRecipes: [...recipes].sort(byNewest).slice(0, RECENT_COUNT),
      emptyMessage: 'No recipes yet. Use the gear icon to add one.',
    };
  }

  const browsing = !showForm && !showImport && !selectedRecipe && !panel;
  const activeView = searchResults === null && browsing ? view : null;

  return (
    <div className="app">
      <header className="app-header">
        <h1>
          <button type="button" className="app-title" onClick={() => goToView({ type: 'recent' })}>
            🍳 Eat Me
          </button>
        </h1>

        <SearchBar
          key={searchKey}
          onSearch={handleSearch}
          onClear={handleClearSearch}
          hasActiveSearch={searchResults !== null}
        />

        <div className="header-menu" ref={menuRef}>
          <button
            type="button"
            className="gear-button"
            aria-label="Add or import recipes"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            ⚙
          </button>
          {menuOpen && (
            <div className="header-menu-popup" role="menu">
              <button type="button" role="menuitem" onClick={() => openForm('add')}>+ Add Recipe</button>
              <button type="button" role="menuitem" onClick={() => openForm('import')}>⬇ Import Recipe</button>
            </div>
          )}
        </div>

        <div className="header-menu account-menu" ref={accountRef}>
          <button
            type="button"
            className="user-button"
            aria-label={`Account menu for ${user?.username}`}
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen((open) => !open)}
          >
            <span aria-hidden="true">👤</span> <span className="user-button-name">{user?.username}</span>
          </button>
          {accountOpen && (
            <div className="header-menu-popup" role="menu">
              {user?.role === 'admin' && (
                <button type="button" role="menuitem" onClick={() => openPanel('admin')}>Manage people</button>
              )}
              <button type="button" role="menuitem" onClick={() => openPanel('password')}>Change password</button>
              <button type="button" role="menuitem" onClick={logout}>Log out</button>
            </div>
          )}
        </div>
      </header>

      <div className="app-container">
        <aside className="sidebar">
          <nav aria-label="Browse recipes">
            <button
              type="button"
              className={`sidebar-link ${activeView?.type === 'new-uncooked' ? 'active' : ''}`}
              onClick={() => goToView({ type: 'new-uncooked' })}
            >
              New &amp; not cooked
            </button>

            <h2 className="sidebar-heading">Categories</h2>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`sidebar-link ${activeView?.type === 'category' && activeView.categoryId === cat.id ? 'active' : ''}`}
                onClick={() => goToView({ type: 'category', categoryId: cat.id })}
              >
                {cat.name}
              </button>
            ))}
            <AddCategory onAdd={handleAddCategory} />
          </nav>
        </aside>

        <main className="main-content">
          {error && <div className="error-message">{error}</div>}
          {loading && <div className="loading">Loading...</div>}

          {panel === 'password' ? (
            <ChangePassword onDone={() => setPanel(null)} />
          ) : panel === 'admin' ? (
            <AdminPanel currentUserId={user?.id} onDone={() => setPanel(null)} />
          ) : showImport ? (
            <ImportRecipe
              categories={categories}
              onSubmit={handleImportedRecipe}
              onCancel={() => setShowImport(false)}
              onStartManualEntry={() => { setShowImport(false); setShowForm(true); }}
            />
          ) : showForm ? (
            <RecipeForm
              categories={categories}
              onSubmit={handleAddRecipe}
              onCancel={() => setShowForm(false)}
            />
          ) : selectedRecipe ? (
            <>
              <button type="button" className="back-link" onClick={() => setSelectedRecipe(null)}>
                ← Back to list
              </button>
              <RecipeDetail
                key={selectedRecipe.id}
                recipe={selectedRecipe}
                categories={categories}
                onUpdate={handleUpdateRecipe}
                onRate={handleRateRecipe}
                onSaveNotes={handleSaveNotes}
                onDelete={handleDeleteRecipe}
                onCooksChanged={loadRecipes}
              />
            </>
          ) : (
            <section>
              <h2 className="browse-heading">{heading}</h2>
              <RecipeGrid
                recipes={gridRecipes}
                onSelectRecipe={handleSelectRecipe}
                emptyMessage={emptyMessage}
              />
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
