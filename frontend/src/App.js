import React, { useState, useEffect, useRef, useContext } from 'react';
import axios from 'axios';
import './App.css';
import RecipeGrid from './components/RecipeGrid';
import RecipeIndex from './components/RecipeIndex';
import MyCooking from './components/MyCooking';
import MyMenu, { menuRecipes } from './components/MyMenu';
import ShoppingList from './components/ShoppingList';
import Menus from './components/Menus';
import NamedMenu from './components/NamedMenu';
import RecipeNav from './components/RecipeNav';
import RecipeDetail from './components/RecipeDetail';
import RecipeForm from './components/RecipeForm';
import ImportRecipe from './components/ImportRecipe';
import SearchBar from './components/SearchBar';
import CookedFilter from './components/CookedFilter';
import BulkMadeBar from './components/BulkMadeBar';
import FamilyBulkBar from './components/FamilyBulkBar';
import { AuthContext } from './components/AuthGate';
import AddCategory from './components/AddCategory';
import Profile from './components/Profile';
import Help from './components/Help';
import AdminPanel from './components/AdminPanel';
import { describeError } from './utils/errors';
import { COOKED_FILTERS, hasBeenCooked, readCookedFilter, saveCookedFilter, hiddenByFilterMessage } from './utils/cookedFilter';
import { isFamilyRecipe, readFamilyOnly, saveFamilyOnly, hiddenByFamilyMessage } from './utils/familyFilter';
import { useRoute, navigate, paths, isBrowseRoute, isFamilyRoute, confirmLeave } from './utils/router';
import FamilyStyle from './components/family/FamilyStyle';
import ViewSwitch from './components/ViewSwitch';
import { groupByLetter } from './utils/indexing';
import { useScrollMemory } from './hooks/useScrollMemory';
import { usePageTitle } from './hooks/usePageTitle';

const RECENT_COUNT = 10;
const SAVED_NOTICE_MS = 6000;
const NEW_WINDOW_MONTHS = 2;

// created_at is a UTC "YYYY-MM-DD HH:MM:SS" string from SQLite
const addedAt = (recipe) => new Date(`${recipe.created_at.replace(' ', 'T')}Z`);
const byNewest = (a, b) => addedAt(b) - addedAt(a) || b.id - a.id;

function isRecentlyAdded(recipe) {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - NEW_WINDOW_MONTHS);
  return addedAt(recipe) >= cutoff;
}

// How list pages are ordered; remembered per browser.
const SORT_KEY = 'recipe-sort';
const SORTS = {
  name: { label: 'Name (A–Z)', compare: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) },
  rating: {
    label: 'Highest rated',
    compare: (a, b) => (b.rating_avg || 0) - (a.rating_avg || 0) || (b.rating_count || 0) - (a.rating_count || 0) || SORTS.name.compare(a, b),
  },
  newest: { label: 'Newest first', compare: byNewest },
  // Never-cooked recipes go last in both cooking orders.
  recent: {
    label: 'Recently cooked',
    compare: (a, b) => (b.last_cooked_on || '').localeCompare(a.last_cooked_on || '') || SORTS.name.compare(a, b),
  },
  most: {
    label: 'Most cooked',
    compare: (a, b) => (b.cook_count || 0) - (a.cook_count || 0) || SORTS.name.compare(a, b),
  },
};
// Whether the sidebar is folded away on wide screens; remembered per browser.
const SIDEBAR_KEY = 'sidebar-collapsed';
function readSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

function readSortChoice() {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return SORTS[saved] ? saved : 'name';
  } catch {
    return 'name';
  }
}

// The list a recipe was opened from ({ label, ids }), so Previous / Next can
// step through it. Kept for this tab only, so a reload keeps it.
const NAV_LIST_KEY = 'recipe-nav-list';
function readNavList() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(NAV_LIST_KEY));
    return saved && typeof saved.label === 'string' && Array.isArray(saved.ids) ? saved : null;
  } catch {
    return null;
  }
}
function saveNavList(list) {
  try {
    if (list) sessionStorage.setItem(NAV_LIST_KEY, JSON.stringify(list));
    else sessionStorage.removeItem(NAV_LIST_KEY);
  } catch { /* storage unavailable: just this page */ }
}

// Lists whose recipes come from browseContent() below.
const GRID_ROUTES = ['home', 'all', 'category', 'uncategorized', 'box', 'favorites', 'new-uncooked', 'search'];

function App() {
  const { user, logout, updateUser } = useContext(AuthContext);
  const route = useRoute();
  const [recipes, setRecipes] = useState([]);
  const [recipesLoaded, setRecipesLoaded] = useState(false);
  const [categories, setCategories] = useState([]);
  const [searchResults, setSearchResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const errorRef = useRef(null);
  const mainRef = useRef(null);
  useScrollMemory(mainRef, route);
  const [browseOpen, setBrowseOpen] = useState(false); // the sidebar, on small screens
  const [searchOpen, setSearchOpen] = useState(false); // the search box, on small screens
  const searchInputRef = useRef(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed); // on wide screens
  const [sortBy, setSortBy] = useState(readSortChoice);
  const [cookedFilter, setCookedFilter] = useState(readCookedFilter);
  const [accountOpen, setAccountOpen] = useState(false);
  const [navList, setNavList] = useState(readNavList);
  const [familyOnly, setFamilyOnly] = useState(readFamilyOnly);
  const [bulkSelected, setBulkSelected] = useState(null); // Set of ids while picking several recipes
  const [bulkMode, setBulkMode] = useState(null); // 'made' | 'family' while picking
  const [bulkNotice, setBulkNotice] = useState(null);
  const [savedNotice, setSavedNotice] = useState(null); // { url, text }: shown only on the recipe just saved
  const accountRef = useRef(null);

  // The screen is decided by the address (see utils/router.js). The recipe on
  // screen is looked up in the list, so it is never a stale copy.
  const selectedRecipe = route.name === 'recipe' ? recipes.find((r) => r.id === route.recipeId) || null : null;

  // Back and Cancel return to the last list you were looking at.
  const lastBrowse = useRef(paths.home());
  const lastList = useRef(paths.home()); // like lastBrowse, but never a search
  if (isBrowseRoute(route)) lastBrowse.current = route.url;
  if (isBrowseRoute(route) && route.name !== 'search') lastList.current = route.url;
  const goBack = () => navigate(lastBrowse.current);

  // À la carte or Family Style. The screen on show decides it; screens that
  // belong to neither (adding a recipe, your profile) keep the one you chose.
  const savedView = user?.prefs?.ui;
  const view = isFamilyRoute(route) ? 'family'
    : isBrowseRoute(route) || route.name === 'recipe' ? 'alacarte'
      : savedView || 'alacarte';
  const homePath = view === 'family' ? paths.familyShelf() : paths.home();

  // Fetch all recipes on mount
  useEffect(() => {
    loadRecipes();
    loadCategories();
  }, []);

  // Picking recipes to mark as made belongs to one list; leaving it or changing
  // what it shows starts over.
  useEffect(() => {
    setBulkSelected(null);
    setBulkMode(null);
    setBulkNotice(null);
  }, [route.url, cookedFilter, familyOnly]);

  // A save button is usually at the bottom of a long form, so bring a new error into view.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // On small screens the search box shows while there is a search, and folds
  // away again on any other screen.
  useEffect(() => {
    setSearchOpen(route.name === 'search');
  }, [route.url, route.name]);

  const toggleSearch = () => {
    setBrowseOpen(false);
    setSearchOpen((open) => !open);
  };
  useEffect(() => {
    if (searchOpen && route.name !== 'search') searchInputRef.current?.focus();
  }, [searchOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // The "saved" message goes away by itself.
  useEffect(() => {
    if (!savedNotice) return undefined;
    const timer = setTimeout(() => setSavedNotice(null), SAVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [savedNotice]);

  // Changing screens can remove the control that had the keyboard's focus,
  // which would send Tab back to the top of the page. Then go on from the new
  // screen, or from the card you opened when you come back to a list.
  const lastRecipeId = useRef(null);
  const focusedUrl = useRef(route.url);
  useEffect(() => {
    const moved = focusedUrl.current !== route.url;
    focusedUrl.current = route.url;
    const cameFrom = lastRecipeId.current;
    lastRecipeId.current = route.name === 'recipe' ? route.recipeId : null;
    const focused = document.activeElement;
    if (!moved || (focused && focused !== document.body)) return;
    const card = cameFrom && mainRef.current?.querySelector(`[data-recipe-id="${cameFrom}"]`);
    (card || mainRef.current)?.focus({ preventScroll: true });
  }, [route]);

  // Close the account menu on Escape or any click outside it
  useEffect(() => {
    if (!accountOpen) return undefined;
    const close = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false);
    };
    const closeOnEscape = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // closing the menu is all Escape does (Family Style would otherwise go up a level)
      setAccountOpen(false);
      accountRef.current?.querySelector('.user-button')?.focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountOpen]);

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      try { localStorage.setItem(SIDEBAR_KEY, collapsed ? '0' : '1'); } catch { /* just this visit */ }
      return !collapsed;
    });
  };

  const changeSort = (value) => {
    setSortBy(value);
    try { localStorage.setItem(SORT_KEY, value); } catch { /* storage unavailable: just this visit */ }
  };

  const changeCookedFilter = (value) => {
    setCookedFilter(value);
    saveCookedFilter(value);
  };
  const toggleFamilyOnly = () => {
    setFamilyOnly((on) => {
      saveFamilyOnly(!on);
      return !on;
    });
  };
  const matchesCooked = COOKED_FILTERS[cookedFilter].matches;
  const matchesFilter = (r) => matchesCooked(r) && (!familyOnly || isFamilyRecipe(r));

  const loadRecipes = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/recipes');
      setRecipes(response.data);
      setError(null);
      return true;
    } catch (err) {
      setError(describeError(err, "Couldn't load recipes"));
      console.error(err);
      return false;
    } finally {
      setLoading(false);
      setRecipesLoaded(true);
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

  const handleSearch = (query) => {
    if (!query.trim()) {
      handleClearSearch();
      return;
    }
    navigate(paths.search(query.trim()));
  };

  const handleClearSearch = () => navigate(lastList.current);

  // Whenever the address is a search, fetch its results.
  useEffect(() => {
    if (route.name !== 'search') {
      setSearchResults(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const response = await axios.get('/api/search', { params: { q: route.q } });
        if (cancelled) return;
        setSearchResults(response.data);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(describeError(err, 'Search failed'));
        console.error(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [route.name, route.q]);

  // Opens a recipe and remembers the list it was picked from, in the order
  // shown, for Previous / Next. Stepping with Previous / Next keeps that list;
  // opening one from elsewhere (My cooking, the shopping list) forgets it.
  // A screen that keeps its own list (a named menu) passes it as `fromList`.
  const handleSelectRecipe = (recipe, fromList = null) => {
    if (route.name !== 'recipe') {
      const list = fromList || listOnScreen();
      setNavList(list);
      saveNavList(list);
    }
    navigate(paths.recipe(recipe.id));
  };

  function listOnScreen() {
    const ids = (list) => list.map((r) => r.id);
    if (GRID_ROUTES.includes(route.name)) return { label, ids: ids(gridRecipes) };
    if (route.name === 'index') return { label: 'the index', ids: groupByLetter(recipes.filter(matchesFilter)).flatMap((g) => ids(g.recipes)) };
    if (route.name === 'menu') return { label: 'This week', ids: ids(menuRecipes(recipes)) };
    return null;
  }

  const uploadPhoto = async (recipeId, photoFile, imageCredit) => {
    const fd = new FormData();
    fd.append('photo', photoFile);
    if (imageCredit) fd.append('image_credit', imageCredit);
    await axios.post(`/api/recipes/${recipeId}/photo`, fd);
  };

  // The recipe and its photo are separate requests. If the recipe saved but the
  // photo didn't, say exactly that so nobody retries and creates a duplicate.
  const photoFailureMessage = (err) => describeError(err, 'Recipe saved, but its photo was not added');

  // Shows a recipe that was just added. The lists may be hiding it (it isn't
  // cooked yet, and they show only cooked recipes by default), so going back to
  // one would look as if the save had failed. If the recipes can't be reloaded,
  // goes home with that error instead of claiming the recipe doesn't exist.
  const openNewRecipe = async (recipeId, photoError) => {
    const loaded = await loadRecipes();
    if (loaded) {
      setNavList(null); // not opened from a list
      saveNavList(null);
      setSavedNotice({ url: paths.recipe(recipeId), text: 'Recipe added' });
    }
    if (loaded || photoError) setError(photoError);
    navigate(loaded ? paths.recipe(recipeId) : paths.home(), { replace: true, force: true }); // saved, so nothing is lost by leaving
  };

  const handleAddRecipe = async (recipeData, photoFile, scanFile) => {
    setError(null); // a repeated failure then shows (and scrolls to) its message again
    let res;
    try {
      res = await axios.post('/api/recipes', recipeData);
    } catch (err) {
      setError(describeError(err, "Couldn't add recipe"));
      console.error(err);
      return false;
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
    if (scanFile) {
      try {
        const fd = new FormData();
        fd.append('scan', scanFile);
        await axios.post(`/api/recipes/${res.data.id}/card-scan`, fd);
      } catch (err) {
        photoError = describeError(err, 'Recipe saved, but the scan of the card was not added');
        console.error(err);
      }
    }
    await openNewRecipe(res.data.id, photoError);
    return true;
  };

  const handleImportedRecipe = async (recipeData, photoFile, sourceImage) => {
    setError(null); // a repeated failure then shows (and scrolls to) its message again
    let res;
    try {
      res = await axios.post('/api/recipes', recipeData);
    } catch (err) {
      setError(describeError(err, "Couldn't save imported recipe"));
      console.error(err);
      return false;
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
    await openNewRecipe(res.data.id, photoError);
    return true;
  };

  const handleUpdateRecipe = async (recipeData, photoFile) => {
    setError(null); // a repeated failure then shows (and scrolls to) its message again
    try {
      await axios.put(`/api/recipes/${selectedRecipe.id}`, recipeData);
    } catch (err) {
      setError(describeError(err, "Couldn't update recipe"));
      console.error(err);
      return false;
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
    // Stay on this recipe after saving; reloading the list refreshes it.
    const loaded = await loadRecipes();
    if (loaded || photoError) setError(photoError);
    if (loaded) setSavedNotice({ url: paths.recipe(selectedRecipe.id), text: 'Changes saved' });
    return true;
  };

  // Adds or removes a recipe from your recipe box. Your own recipes are always in it.
  const handleToggleBox = async (recipeId, inBox) => {
    try {
      const res = await axios.put(`/api/recipes/${recipeId}/box`, { in_box: inBox });
      const { box_added, in_my_box } = res.data;
      const apply = (r) => (r.id === recipeId ? { ...r, box_added, in_my_box } : r);
      setRecipes((prev) => prev.map(apply));
      setSearchResults((prev) => (prev ? prev.map(apply) : prev));
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't update your recipe box"));
      console.error(err);
    }
  };

  // Keeps a recipe's cook count and last-cooked day current after a cook is
  // logged, moved or removed, without reloading every recipe. Leaves state
  // untouched when nothing changed.
  const handleCookCountChange = (recipeId, count, lastCookedOn = null) => {
    const update = (prev) => {
      const current = prev?.find((r) => r.id === recipeId);
      if (!current || (current.cook_count === count && current.last_cooked_on === lastCookedOn)) return prev;
      return prev.map((r) => (r.id === recipeId ? { ...r, cook_count: count, last_cooked_on: lastCookedOn } : r));
    };
    setRecipes(update);
    setSearchResults(update);
  };

  // Applies a change made from a Family Style card (such as a new scan) to the lists.
  const handleRecipePatched = (recipeId, patch) => {
    const apply = (r) => (r.id === recipeId ? { ...r, ...patch } : r);
    setRecipes((prev) => prev.map(apply));
    setSearchResults((prev) => (prev ? prev.map(apply) : prev));
  };

  // Keeps lists right after "We've made this" is marked or unmarked on a recipe.
  const handleMadeBeforeChange = (recipeId, madeBeforeCount, iMadeBefore) => {
    const apply = (r) => (r.id === recipeId ? { ...r, made_before_count: madeBeforeCount, i_made_before: iMadeBefore } : r);
    setRecipes((prev) => prev.map(apply));
    setSearchResults((prev) => (prev ? prev.map(apply) : prev));
  };

  // Marks the picked recipes "We've made this" in one go.
  const handleBulkMade = async (ids) => {
    try {
      const res = await axios.put('/api/made-before', { recipe_ids: ids, made: true });
      const updates = new Map(res.data.recipes.map((r) => [r.id, r]));
      const apply = (r) => {
        const u = updates.get(r.id);
        return u ? { ...r, made_before_count: u.made_before_count, i_made_before: u.i_made_before } : r;
      };
      setRecipes((prev) => prev.map(apply));
      setSearchResults((prev) => (prev ? prev.map(apply) : prev));
      setBulkSelected(null);
      setBulkMode(null);
      setBulkNotice(`Marked ${ids.length === 1 ? '1 recipe' : `${ids.length} recipes`} "We've made this".`);
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't mark those recipes"));
      console.error(err);
    }
  };

  // Moves the picked recipes into or out of Family in one go.
  const handleBulkFamily = async (ids, isFamily) => {
    try {
      await axios.post('/api/recipes/bulk-family', { ids, is_family: isFamily });
      const picked = new Set(ids);
      const apply = (r) => (picked.has(r.id) ? { ...r, is_family: isFamily } : r);
      setRecipes((prev) => prev.map(apply));
      setSearchResults((prev) => (prev ? prev.map(apply) : prev));
      setBulkSelected(null);
      setBulkMode(null);
      const n = ids.length === 1 ? '1 recipe' : `${ids.length} recipes`;
      setBulkNotice(isFamily ? `Moved ${n} to Family.` : `Took ${n} out of Family.`);
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't move those recipes"));
      console.error(err);
    }
  };

  const toggleBulkPick = (id) => {
    setBulkSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Puts a recipe on your menu or takes it off. The menu is private to you.
  const handleToggleMenu = async (recipeId, onMenu) => {
    try {
      const res = await axios.put(`/api/recipes/${recipeId}/menu`, { on_menu: onMenu });
      const apply = (r) => (r.id === recipeId ? { ...r, on_my_menu: res.data.on_my_menu } : r);
      setRecipes((prev) => prev.map(apply));
      setSearchResults((prev) => (prev ? prev.map(apply) : prev));
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't update this week's recipes"));
      console.error(err);
    }
  };

  const handleClearMenu = async () => {
    try {
      await axios.delete('/api/menu');
      const apply = (r) => (r.on_my_menu ? { ...r, on_my_menu: false } : r);
      setRecipes((prev) => prev.map(apply));
      setSearchResults((prev) => (prev ? prev.map(apply) : prev));
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't clear this week's recipes"));
      console.error(err);
    }
  };

  // Favorites a recipe (which also puts it in your box) or removes the favorite.
  const handleToggleFavorite = async (recipeId, favorite) => {
    try {
      const res = await axios.put(`/api/recipes/${recipeId}/favorite`, { favorite });
      const { fav_count, i_favorited, in_my_box, favorited_by } = res.data;
      const apply = (r) => (r.id === recipeId ? { ...r, fav_count, i_favorited, in_my_box, favorited_by } : r);
      setRecipes((prev) => prev.map(apply));
      setSearchResults((prev) => (prev ? prev.map(apply) : prev));
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't update your favorite"));
      console.error(err);
    }
  };

  // Saves your own rating, then shows the new average (which includes everyone's).
  const handleRateRecipe = async (recipeId, rating) => {
    try {
      const res = await axios.put(`/api/recipes/${recipeId}/rating`, { rating });
      const { my_rating, rating_avg, rating_count } = res.data;
      const apply = (r) => (r.id === recipeId ? { ...r, my_rating, rating_avg, rating_count } : r);
      setRecipes((prev) => prev.map(apply));
      setSearchResults((prev) => (prev ? prev.map(apply) : prev));
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't save rating"));
      console.error(err);
    }
  };

  const handleDeleteRecipe = async (recipeId) => {
    const title = recipes.find((r) => r.id === recipeId)?.title;
    if (window.confirm(`Delete ${title ? `"${title}"` : 'this recipe'}? This can't be undone.`)) {
      try {
        await axios.delete(`/api/recipes/${recipeId}`);
        navigate(lastBrowse.current, { replace: true });
        loadRecipes();
        setError(null);
      } catch (err) {
        setError(describeError(err, "Couldn't delete recipe"));
        console.error(err);
      }
    }
  };

  // Switching views remembers the choice with your account, so every device
  // opens the same way next time.
  const switchView = (next) => {
    setAccountOpen(false);
    setBrowseOpen(false);
    navigate(next === 'family' ? paths.familyShelf() : paths.home());
    if (next === savedView) return;
    updateUser?.((u) => (u ? { ...u, prefs: { ...u.prefs, ui: next } } : u));
    axios.patch('/api/auth/prefs', { ui: next }).catch((err) => console.error('Could not save the view choice', err));
  };

  // Arriving at the front page opens the view you use. Before you've chosen,
  // that is Family Style once there are family recipes to see.
  const landingChecked = useRef(false);
  useEffect(() => {
    if (landingChecked.current || (recipes.length === 0 && savedView === undefined)) return;
    landingChecked.current = true;
    if (route.name !== 'home') return;
    const preferred = savedView || (recipes.some((r) => r.is_family) ? 'family' : 'alacarte');
    if (preferred === 'family') navigate(paths.familyShelf(), { replace: true });
  }, [recipes, savedView, route.name]);

  const go = (path) => {
    setAccountOpen(false);
    setBrowseOpen(false);
    navigate(path);
  };

  const { heading, label, gridRecipes, emptyMessage, sortable, filterable, footer } = browseContent();

  function browseContent() {
    const sorted = (list) => [...list].sort(SORTS[sortBy].compare);
    // Applies the Cooked / Not cooked yet / All choice. When it hides everything
    // in a list that has recipes, the empty message says how to see them.
    const filtered = (list, emptyMessage) => {
      const shown = list.filter(matchesFilter);
      const hidAll = shown.length === 0 && list.length > 0;
      if (!hidAll) return { shown, emptyMessage };
      // Say which filter is hiding them: Family only, if the cooked choice alone would show some.
      const familyHidAll = familyOnly && list.some(matchesCooked);
      return { shown, emptyMessage: familyHidAll ? hiddenByFamilyMessage(list.length) : hiddenByFilterMessage(cookedFilter, list.length) };
    };

    if (route.name === 'search') {
      // Every match, cooked or not: a search that quietly leaves some out
      // looks as if those recipes don't exist.
      const found = searchResults || [];
      return { heading: `Search results (${found.length})`, label: 'Search results', gridRecipes: found, emptyMessage: 'No recipes match your search' };
    }
    if (route.name === 'all') {
      const { shown, emptyMessage: empty } = filtered(recipes, 'No recipes yet');
      return { heading: `All recipes (${shown.length})`, label: 'All recipes', gridRecipes: sorted(shown), emptyMessage: empty, sortable: true, filterable: true };
    }
    if (route.name === 'category') {
      const name = categories.find((c) => c.id === route.categoryId)?.name || 'Category';
      const { shown, emptyMessage: empty } = filtered(
        recipes.filter((r) => r.category_id === route.categoryId),
        'No recipes in this category yet'
      );
      return { heading: name, label: name, gridRecipes: sorted(shown), emptyMessage: empty, sortable: true, filterable: true };
    }
    if (route.name === 'uncategorized') {
      const { shown, emptyMessage: empty } = filtered(recipes.filter((r) => !r.category_id), 'Every recipe has a category');
      return { heading: 'Uncategorized', label: 'Uncategorized', gridRecipes: sorted(shown), emptyMessage: empty, sortable: true, filterable: true };
    }
    if (route.name === 'box') {
      const { shown, emptyMessage: empty } = filtered(
        recipes.filter((r) => r.in_my_box),
        'Your recipe box is empty. Recipes you add appear here, and you can add any other recipe with the "Add to my recipe box" button.'
      );
      return { heading: `My recipe box (${shown.length})`, label: 'My recipe box', gridRecipes: sorted(shown), emptyMessage: empty, sortable: true, filterable: true };
    }
    if (route.name === 'favorites') {
      const { shown, emptyMessage: empty } = filtered(
        recipes.filter((r) => r.i_favorited),
        'You have no favorites yet. Use the ♡ Favorite button on a recipe to add one.'
      );
      return { heading: `My favorites (${shown.length})`, label: 'My favorites', gridRecipes: sorted(shown), emptyMessage: empty, sortable: true, filterable: true };
    }
    if (route.name === 'new-uncooked') {
      // Not cooked by definition, so the cooked filter doesn't apply here.
      return {
        heading: `Added in the last ${NEW_WINDOW_MONTHS} months, not yet cooked`,
        label: 'New & not cooked',
        gridRecipes: sorted(recipes.filter((r) => isRecentlyAdded(r) && !hasBeenCooked(r))),
        emptyMessage: 'Nothing new waiting to be cooked',
        sortable: true,
      };
    }
    // No cooked filter here either: what was just added is usually not cooked yet.
    return {
      heading: 'Recently added',
      label: 'Recently added',
      gridRecipes: [...recipes].sort(byNewest).slice(0, RECENT_COUNT),
      emptyMessage: 'No recipes yet. Use "+ Add" at the top to add one.',
      footer: recipes.length > RECENT_COUNT && (
        <button type="button" className="btn btn-secondary show-all" onClick={() => go(paths.all())}>
          Browse all recipes
        </button>
      ),
    };
  }

  const isAdmin = user?.role === 'admin';
  const menuCount = recipes.filter((r) => r.on_my_menu).length;
  const favoriteCount = recipes.filter((r) => r.i_favorited).length;
  const screen = route.name === 'people' && !isAdmin ? 'home' : route.name;
  const pageTitle = {
    home: '',
    recipe: selectedRecipe ? selectedRecipe.title : 'Recipe',
    search: `Search: ${route.q}`,
    add: 'Add a recipe',
    import: 'Import a recipe',
    profile: 'Profile',
    help: 'Help',
    'family-shelf': 'Family recipe boxes',
    'family-box': 'Recipe box',
    'family-category': 'Recipe box',
    'family-card': 'Recipe card',
    people: 'Manage people',
    cooking: 'My cooking',
    menu: 'This week',
    menus: 'Saved menus',
    'named-menu': 'Saved menu',
    shopping: 'Shopping list',
    index: 'Index',
  }[screen] ?? label;
  usePageTitle(pageTitle);

  return (
    <div className="app">
      <header className="app-header">
        {/* Only shown on small screens, where the list would otherwise push the recipes down. */}
        <button
          type="button"
          className="header-icon sidebar-toggle"
          aria-expanded={browseOpen}
          aria-controls="browse-nav"
          aria-label="Browse recipes"
          onClick={() => { setSearchOpen(false); setBrowseOpen((open) => !open); }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <h1>
          <button type="button" className="app-title" onClick={() => go(homePath)}>
            <span className="app-title-icon">🍳 </span>Second Helpings
          </button>
        </h1>

        <ViewSwitch value={view} onChange={switchView} className="wide-only view-switch-header" />

        <button
          type="button"
          className="header-icon search-toggle"
          aria-expanded={searchOpen}
          aria-label="Search"
          onClick={toggleSearch}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
        </button>

        <SearchBar
          open={searchOpen}
          inputRef={searchInputRef}
          onSearch={handleSearch}
          onClear={handleClearSearch}
          hasActiveSearch={route.name === 'search'}
          initialQuery={route.name === 'search' ? route.q : ''}
        />

        <div className="header-actions">
          <button type="button" className="header-action header-action-primary" onClick={() => go(paths.add())}>
            + Add<span className="wide-only"> recipe</span>
          </button>
          <button type="button" className="header-action wide-only" onClick={() => go(paths.import())}>
            Import
          </button>
        </div>

        <div className="header-menu account-menu" ref={accountRef}>
          <button
            type="button"
            className="user-button"
            aria-label={`Account menu for ${user?.name || user?.username}`}
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            onClick={() => setAccountOpen((open) => !open)}
          >
            <span aria-hidden="true">👤</span> <span className="user-button-name">{user?.name || user?.username}</span>
          </button>
          {accountOpen && (
            <div className="header-menu-popup" role="menu">
              {/* On small screens the header has no room for the Import button. */}
              <button type="button" role="menuitem" className="phone-only" onClick={() => go(paths.import())}>Import a recipe</button>
              {isAdmin && (
                <button type="button" role="menuitem" onClick={() => go(paths.people())}>Manage people</button>
              )}
              <button type="button" role="menuitem" onClick={() => go(paths.profile())}>Profile</button>
              <button type="button" role="menuitem" onClick={() => go(paths.help())}>Help</button>
              <button type="button" role="menuitem" onClick={() => { if (confirmLeave()) logout(); }}>Log out</button>
            </div>
          )}
        </div>
      </header>

      <div className={`app-container ${view === 'family' && isFamilyRoute(route) ? 'app-container-family' : ''}`}>
        <aside className={`sidebar ${browseOpen ? 'sidebar-open' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
          {/* Wide screens only: folds the sidebar to a thin strip to give the recipes more room. */}
          <button
            type="button"
            className="sidebar-collapse"
            aria-expanded={!sidebarCollapsed}
            aria-controls="browse-nav"
            aria-label={sidebarCollapsed ? 'Show the sidebar' : 'Hide the sidebar'}
            title={sidebarCollapsed ? 'Show the sidebar' : 'Hide the sidebar'}
            onClick={toggleSidebar}
          >
            <span aria-hidden="true">{sidebarCollapsed ? '»' : '«'}</span>
          </button>
          <nav id="browse-nav" aria-label="Browse recipes">
            {/* On phones the header has no room, so the switch leads the menu. */}
            <ViewSwitch value={view} onChange={switchView} className="phone-only view-switch-drawer" />

            <button
              type="button"
              className={`sidebar-link sidebar-link-box ${route.name === 'box' ? 'active' : ''}`}
              onClick={() => go(paths.box())}
            >
              My recipe box
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'favorites' ? 'active' : ''}`}
              onClick={() => go(paths.favorites())}
            >
              My favorites{favoriteCount > 0 && ` (${favoriteCount})`}
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'cooking' ? 'active' : ''}`}
              onClick={() => go(paths.cooking())}
            >
              My cooking
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'menu' ? 'active' : ''}`}
              onClick={() => go(paths.menu())}
            >
              This week{menuCount > 0 && ` (${menuCount})`}
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'menus' || route.name === 'named-menu' ? 'active' : ''}`}
              onClick={() => go(paths.menus())}
            >
              Saved menus
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'shopping' ? 'active' : ''}`}
              onClick={() => go(paths.shopping())}
            >
              Shopping list
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'all' ? 'active' : ''}`}
              onClick={() => go(paths.all())}
            >
              All recipes
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'new-uncooked' ? 'active' : ''}`}
              onClick={() => go(paths.newUncooked())}
            >
              New &amp; not cooked
            </button>

            <button
              type="button"
              className={`sidebar-link ${route.name === 'index' ? 'active' : ''}`}
              onClick={() => go(paths.index())}
            >
              Index
            </button>

            <h2 className="sidebar-heading">Categories</h2>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`sidebar-link ${route.name === 'category' && route.categoryId === cat.id ? 'active' : ''}`}
                onClick={() => go(paths.category(cat.id))}
              >
                {cat.name}
              </button>
            ))}
            {recipes.some((r) => !r.category_id) && (
              <button
                type="button"
                className={`sidebar-link sidebar-link-muted ${route.name === 'uncategorized' ? 'active' : ''}`}
                onClick={() => go(paths.uncategorized())}
              >
                Uncategorized
              </button>
            )}
            {isAdmin && <AddCategory onAdd={handleAddCategory} />}
          </nav>
        </aside>

        <main className="main-content" ref={mainRef} tabIndex={-1} aria-label={pageTitle || label}>
          {savedNotice?.url === route.url && <div className="saved-notice" role="status">✓ {savedNotice.text}</div>}
          {error && <div className="error-message" role="alert" ref={errorRef}>{error}</div>}
          {loading && <div className="loading">Loading...</div>}

          {screen === 'profile' ? (
            <Profile onDone={goBack} />
          ) : screen === 'help' ? (
            <Help />
          ) : screen === 'people' ? (
            <AdminPanel currentUserId={user?.id} onDone={goBack} />
          ) : screen === 'import' ? (
            <ImportRecipe
              categories={categories}
              onSubmit={handleImportedRecipe}
              onCancel={goBack}
              onStartManualEntry={() => navigate(paths.add(), { replace: true })}
            />
          ) : screen === 'add' ? (
            <RecipeForm
              categories={categories}
              onSubmit={handleAddRecipe}
              onCancel={goBack}
              defaultFamily={view === 'family' || lastBrowse.current.startsWith(paths.familyShelf())}
            />
          ) : isFamilyRoute(route) ? (
            <FamilyStyle
              route={route}
              recipes={recipes}
              categories={categories}
              onRecipePatched={handleRecipePatched}
              onAddRecipe={() => go(paths.add())}
            />
          ) : screen === 'recipe' ? (
            <>
              <div className="recipe-top-bar">
                <button type="button" className="back-link" onClick={goBack}>
                  ← Back to list
                </button>
                {selectedRecipe && (
                  <RecipeNav
                    recipes={navList?.ids.includes(selectedRecipe.id) ? recipes : recipes.filter((r) => matchesFilter(r) || r.id === selectedRecipe.id)}
                    recipe={selectedRecipe}
                    list={navList}
                    onSelectRecipe={handleSelectRecipe}
                  />
                )}
              </div>
              {selectedRecipe ? (
                <RecipeDetail
                  key={selectedRecipe.id}
                  recipe={selectedRecipe}
                  categories={categories}
                  onUpdate={handleUpdateRecipe}
                  onRate={handleRateRecipe}
                  onToggleBox={handleToggleBox}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleMenu={handleToggleMenu}
                  onOpenShoppingList={() => go(paths.shopping())}
                  onOpenMenus={() => go(paths.menus())}
                  onDelete={handleDeleteRecipe}
                  onCookCountChange={handleCookCountChange}
                  onMadeBeforeChange={handleMadeBeforeChange}
                />
              ) : recipesLoaded && !loading ? (
                <p className="recipe-grid-empty">That recipe could not be found. It may have been deleted.</p>
              ) : null}
            </>
          ) : screen === 'menu' ? (
            <MyMenu
              recipes={recipes}
              onSelectRecipe={handleSelectRecipe}
              onRemove={(id) => handleToggleMenu(id, false)}
              onClear={handleClearMenu}
              onOpenShoppingList={() => go(paths.shopping())}
            />
          ) : screen === 'menus' ? (
            <Menus
              onOpenMenu={(id) => go(paths.namedMenu(id))}
              onOpenRunningMenu={() => go(paths.menu())}
              runningCount={menuCount}
            />
          ) : screen === 'named-menu' ? (
            <NamedMenu
              key={route.menuId}
              menuId={route.menuId}
              allRecipes={recipes}
              onSelectRecipe={handleSelectRecipe}
              onOpenShoppingList={() => go(paths.shopping())}
              onDeleted={() => navigate(paths.menus(), { replace: true })}
            />
          ) : screen === 'shopping' ? (
            <ShoppingList onSelectRecipe={handleSelectRecipe} />
          ) : screen === 'cooking' ? (
            <MyCooking onSelectRecipe={handleSelectRecipe} />
          ) : screen === 'index' ? (
            <section>
              <div className="browse-header">
                <h2 className="browse-heading">Index</h2>
                <CookedFilter value={cookedFilter} onChange={changeCookedFilter} />
                <FamilyOnlyToggle on={familyOnly} onToggle={toggleFamilyOnly} />
              </div>
              <RecipeIndex recipes={recipes.filter(matchesFilter)} categories={categories} onSelectRecipe={handleSelectRecipe} />
            </section>
          ) : (
            <section>
              <div className="browse-header">
                <h2 className="browse-heading">{heading}</h2>
                <div className="browse-controls">
                  {filterable && <CookedFilter value={cookedFilter} onChange={changeCookedFilter} />}
                  {filterable && <FamilyOnlyToggle on={familyOnly} onToggle={toggleFamilyOnly} />}
                  {sortable && gridRecipes.length > 1 && (
                    <label className="sort-control">
                      Sort by{' '}
                      <select value={sortBy} onChange={(e) => changeSort(e.target.value)}>
                        {Object.entries(SORTS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              </div>
              <div className="bulk-bars">
                {/* Only offered where something here isn't marked cooked yet. */}
                {bulkMode !== 'family' && (bulkSelected || bulkNotice || gridRecipes.some((r) => !hasBeenCooked(r))) && (
                  <BulkMadeBar
                    shown={gridRecipes}
                    selected={bulkMode === 'made' ? bulkSelected : null}
                    onStart={() => { setBulkNotice(null); setBulkMode('made'); setBulkSelected(new Set()); }}
                    onChange={setBulkSelected}
                    onCancel={() => { setBulkSelected(null); setBulkMode(null); }}
                    onMark={handleBulkMade}
                    notice={bulkMode === null ? bulkNotice : null}
                  />
                )}
                {/* Only offered where some of these recipes are yours to move. */}
                {bulkMode !== 'made' && gridRecipes.some((r) => r.can_edit) && (
                  <FamilyBulkBar
                    selectable={gridRecipes.filter((r) => r.can_edit)}
                    selected={bulkMode === 'family' ? bulkSelected : null}
                    onStart={() => { setBulkNotice(null); setBulkMode('family'); setBulkSelected(new Set()); }}
                    onChange={setBulkSelected}
                    onCancel={() => { setBulkSelected(null); setBulkMode(null); }}
                    onMove={handleBulkFamily}
                  />
                )}
              </div>
              <RecipeGrid
                recipes={gridRecipes}
                onSelectRecipe={handleSelectRecipe}
                emptyMessage={emptyMessage}
                selected={bulkSelected}
                onToggleSelected={toggleBulkPick}
                isSelectable={bulkMode === 'family' ? (r) => r.can_edit : undefined}
              />
              {footer}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

// "Family only" next to the Cooked filter: narrows the list to family recipes.
function FamilyOnlyToggle({ on, onToggle }) {
  return (
    <button type="button" className={`cooked-filter-option family-only-toggle ${on ? 'active' : ''}`} aria-pressed={on} onClick={onToggle}>
      Family only
    </button>
  );
}

export default App;
