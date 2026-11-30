import React, { useEffect, useState } from 'react';

// `initialQuery` is the search in the address bar, so the box shows it after a
// reload or when following a link, and empties when you leave the search.
function SearchBar({ onSearch, onClear, hasActiveSearch, initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery);
  useEffect(() => { setQuery(initialQuery); }, [initialQuery]);

  const handleSearch = (e) => {
    e.preventDefault();
    onSearch(query);
  };

  const handleClear = () => {
    setQuery('');
    onClear();
  };

  return (
    <form className="search-container" onSubmit={handleSearch} role="search">
      <input
        type="text"
        className="search-input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search recipes, ingredients, tags..."
        aria-label="Search recipes"
      />
      <button type="submit" className="btn btn-primary">Search</button>
      {hasActiveSearch && (
        <button type="button" className="btn btn-secondary" onClick={handleClear}>
          Clear
        </button>
      )}
    </form>
  );
}

export default SearchBar;
