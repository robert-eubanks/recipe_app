import React, { useState } from 'react';

function SearchBar({ onSearch, onClear, hasActiveSearch }) {
  const [query, setQuery] = useState('');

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
