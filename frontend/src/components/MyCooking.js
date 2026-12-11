import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { describeError } from '../utils/errors';
import { formatDay } from '../utils/dates';

const PAGE_SIZE = 20;

const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

// "October 2026", for grouping the journal by month.
function monthOf(day) {
  const [y, m] = day.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
}

function RecipeLink({ recipeId, title, onSelectRecipe }) {
  return (
    <button type="button" className="my-cooking-recipe" onClick={() => onSelectRecipe({ id: recipeId })}>
      {title}
    </button>
  );
}

// Your own cooking: totals, what you make most, favorites you haven't made in a
// while, and a journal of every cook, newest first.
function MyCooking({ onSelectRecipe }) {
  const [stats, setStats] = useState(null);
  const [journal, setJournal] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(null);

  useEffect(() => {
    axios.get('/api/me/cooking')
      .then((res) => setStats(res.data))
      .catch((err) => setError(describeError(err, "Couldn't load your cooking")));
  }, []);

  const loadJournal = useCallback(async (p) => {
    try {
      const res = await axios.get('/api/me/cooks', { params: { page: p, limit: PAGE_SIZE } });
      setJournal(res.data);
    } catch (err) {
      setError(describeError(err, "Couldn't load your cooking journal"));
    }
  }, []);
  useEffect(() => { loadJournal(page); }, [loadJournal, page]);

  if (error) return <div className="error-message">{error}</div>;
  if (!stats || !journal) return <div className="loading">Loading...</div>;

  if (stats.total_cooks === 0) {
    return (
      <section className="my-cooking">
        <h2 className="browse-heading">My cooking</h2>
        <p className="recipe-grid-empty">
          Nothing logged yet. Open a recipe and tap "Cooked today" after you make it, and it will show up here.
        </p>
      </section>
    );
  }

  // Consecutive entries in the same month share a heading.
  const months = [];
  for (const entry of journal.entries) {
    const label = monthOf(entry.cooked_on);
    if (months.length === 0 || months[months.length - 1].label !== label) months.push({ label, entries: [] });
    months[months.length - 1].entries.push(entry);
  }

  return (
    <section className="my-cooking">
      <h2 className="browse-heading">My cooking</h2>

      <p className="my-cooking-totals">
        {stats.total_cooks} {stats.total_cooks === 1 ? 'cook' : 'cooks'} of {stats.recipes_cooked} {stats.recipes_cooked === 1 ? 'recipe' : 'recipes'}
        {' · '}{stats.last_30_days} in the last 30 days
      </p>

      <div className="my-cooking-panels">
        <div className="my-cooking-panel">
          <h3>Most cooked</h3>
          <ol className="my-cooking-list">
            {stats.most_cooked.map((r) => (
              <li key={r.id}>
                <RecipeLink recipeId={r.id} title={r.title} onSelectRecipe={onSelectRecipe} />
                <span className="my-cooking-meta">{times(r.count)} · last {formatDay(r.last_cooked_on)}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="my-cooking-panel">
          <h3>Favorites you haven't made in a while</h3>
          {stats.favorites_not_lately.length === 0 ? (
            <p className="my-cooking-meta">
              You've made all your favorites in the last {stats.not_lately_days} days, or you haven't favorited any yet.
            </p>
          ) : (
            <ul className="my-cooking-list">
              {stats.favorites_not_lately.map((r) => (
                <li key={r.id}>
                  <RecipeLink recipeId={r.id} title={r.title} onSelectRecipe={onSelectRecipe} />
                  <span className="my-cooking-meta">{r.last_cooked_on ? `last ${formatDay(r.last_cooked_on)}` : 'never cooked'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <h3 className="my-cooking-journal-heading">Journal</h3>
      {months.map((month) => (
        <div key={month.label} className="my-cooking-month">
          <h4>{month.label}</h4>
          <ul className="my-cooking-journal">
            {month.entries.map((entry) => (
              <li key={entry.id}>
                <span className="my-cooking-day">{formatDay(entry.cooked_on)}</span>
                <RecipeLink recipeId={entry.recipe_id} title={entry.title} onSelectRecipe={onSelectRecipe} />
                {entry.review && <p className="my-cooking-note">{entry.review}</p>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {journal.pages > 1 && (
        <div className="cook-history-pager">
          <button className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Newer</button>
          <span>Page {page} of {journal.pages}</span>
          <button className="btn btn-secondary" disabled={page >= journal.pages} onClick={() => setPage(page + 1)}>Older ›</button>
        </div>
      )}
    </section>
  );
}

export default MyCooking;
