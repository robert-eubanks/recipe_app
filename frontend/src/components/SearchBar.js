import React, { useEffect, useState } from 'react';

// `initialQuery` is the search in the address bar, so the box shows it after a
// reload or when following a link, and empties when you leave the search.
// `open` only matters on small screens, where the box is behind a search button.
function SearchBar({ onSearch, onClear, hasActiveSearch, initialQuery = '', open = false, inputRef }) {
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
    <form className={`search-container ${open ? 'search-open' : ''}`} onSubmit={handleSearch} role="search">
      <input
        ref={inputRef}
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
